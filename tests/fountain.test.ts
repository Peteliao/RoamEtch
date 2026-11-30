import { describe, expect, it } from 'vitest';
import qrcode from 'qrcode-generator';
import {
  createFountainEncoder,
  FountainDecoder,
  type FountainEncoder
} from '../src/core/fountain';

const TRANSFER_ID = '0123456789abcdef';
const CHUNK_SIZE = 32;
const HEADER_BYTES = 23;

function pattern(length: number, salt = 11): Uint8Array {
  return Uint8Array.from({ length }, (_, index) => (index * 37 + salt) & 0xff);
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function encodeFrame(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeFrame(text: string) {
  const normalized = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    bytes,
    view,
    id: hex(bytes.subarray(4, 12)),
    kind: bytes[12] as 0 | 1 | 2,
    seed: view.getUint32(13, false),
    body: bytes.subarray(HEADER_BYTES)
  };
}

// Independent, bit-at-a-time CRC implementation for crafting valid corrupt frames.
function crc32(bytes: Uint8Array, initial = 0): number {
  let crc = (initial ^ 0xffffffff) >>> 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function continuedCrc32(bytes: Uint8Array, initial: number): number {
  let crc = (initial ^ 0xffffffff) >>> 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function seal(bytes: Uint8Array): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint16(17, bytes.length - HEADER_BYTES, false);
  const checksum = continuedCrc32(bytes.subarray(HEADER_BYTES), crc32(bytes.subarray(0, 19)));
  view.setUint32(19, checksum, false);
  return encodeFrame(bytes);
}

function mutateFrame(text: string, mutate: (bytes: Uint8Array) => void, reseal = false): string {
  const { bytes } = decodeFrame(text);
  mutate(bytes);
  return reseal ? seal(bytes) : encodeFrame(bytes);
}

function replaceBody(text: string, body: Uint8Array): string {
  const { bytes } = decodeFrame(text);
  const replacement = new Uint8Array(HEADER_BYTES + body.length);
  replacement.set(bytes.subarray(0, HEADER_BYTES));
  replacement.set(body, HEADER_BYTES);
  return seal(replacement);
}

function systematicFrames(encoder: FountainEncoder): string[] {
  const frames: string[] = [];
  for (let index = 1; frames.length < encoder.sourceCount; index++) {
    const frame = encoder.frameAt(index);
    const decoded = decodeFrame(frame);
    if (decoded.kind === 1) frames[decoded.view.getUint16(HEADER_BYTES, false)] = frame;
  }
  return frames;
}

function parityFrames(encoder: FountainEncoder, count: number): string[] {
  const frames: string[] = [];
  for (let index = 1; frames.length < count; index++) {
    const frame = encoder.frameAt(index);
    if (decodeFrame(frame).kind === 2) frames.push(frame);
  }
  return frames;
}

function feed(decoder: FountainDecoder, frames: string[]) {
  return frames.map(frame => decoder.addFrame(frame));
}

async function makeEncoder(data: Uint8Array, chunkSize = CHUNK_SIZE, transferId = TRANSFER_ID) {
  return createFountainEncoder(data, { transferId, chunkSize });
}

describe('fountain QR transfer', () => {
  it('round-trips arbitrary bytes with repeatable metadata, systematic and parity frames', async () => {
    const data = pattern(97);
    const encoder = await makeEncoder(data);
    const repeat = await makeEncoder(data);
    expect(encoder.chunkSize).toBe(CHUNK_SIZE);
    expect(encoder.sourceCount).toBe(4);
    expect(encoder.frameIntervalMs).toBeGreaterThan(0);
    expect(encoder.meta).toMatchObject({ v: 1, id: TRANSFER_ID, size: 97, chunks: 4, chunkSize: CHUNK_SIZE });
    expect(encoder.meta.sha256).toMatch(/^[0-9a-f]{64}$/);
    for (let index = 0; index < 40; index++) expect(encoder.frameAt(index)).toBe(repeat.frameAt(index));

    const metadata = decodeFrame(encoder.frameAt(0));
    expect(new TextDecoder().decode(metadata.bytes.subarray(0, 4))).toBe('RFT1');
    expect(metadata.kind).toBe(0);
    expect(metadata.body.length).toBe(metadata.view.getUint16(17, false));
    expect(metadata.view.getUint32(19, false)).toBe(
      continuedCrc32(metadata.body, crc32(metadata.bytes.subarray(0, 19)))
    );
    expect(JSON.parse(new TextDecoder().decode(metadata.body))).toEqual(encoder.meta);
    expect(encoder.frameAt(0)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeFrame(encoder.frameAt(1)).kind).toBe(1);
    expect(decodeFrame(encoder.frameAt(2)).kind).toBe(2);
    expect(decodeFrame(encoder.frameAt(3)).kind).toBe(1);
    expect(decodeFrame(encoder.frameAt(4)).kind).toBe(2);
    expect(decodeFrame(encoder.frameAt(5)).kind).toBe(1);
    expect(decodeFrame(encoder.frameAt(8)).kind).toBe(0);
    expect(decodeFrame(encoder.frameAt(9)).kind).toBe(2);
    expect(decodeFrame(encoder.frameAt(10)).kind).toBe(1);
    expect(decodeFrame(encoder.frameAt(11)).kind).toBe(2);
    expect(decodeFrame(encoder.frameAt(9)).seed).toBe(3);
    expect(decodeFrame(encoder.frameAt(11)).seed).toBe(4);

    const decoder = new FountainDecoder();
    expect(decoder.addFrame(encoder.frameAt(0)).state).toBe('metadata');
    feed(decoder, systematicFrames(encoder));
    expect(decoder.progress).toMatchObject({ received: 4, total: 4, missing: 0, complete: true });
    const finished = await decoder.tryFinish();
    expect(finished).toEqual(data);
    finished![0] ^= 0xff;
    expect(await decoder.tryFinish()).toEqual(data);
  });

  it('round-trips an empty payload', async () => {
    const encoder = await makeEncoder(new Uint8Array());
    const decoder = new FountainDecoder();
    expect(encoder.sourceCount).toBe(0);
    expect(encoder.meta.chunks).toBe(0);
    expect(decoder.addFrame(encoder.frameAt(0)).state).toBe('metadata');
    expect(await decoder.tryFinish()).toEqual(new Uint8Array());
    expect(await decoder.tryFinish()).toEqual(new Uint8Array());
  });

  it('recovers substantial dropped source frames using parity peeling', async () => {
    const data = pattern(32 * CHUNK_SIZE, 23);
    const encoder = await makeEncoder(data);
    const decoder = new FountainDecoder();
    const missing = new Set([2, 5, 9, 15, 20, 27, 30, 31]);
    decoder.addFrame(encoder.frameAt(0));
    feed(decoder, systematicFrames(encoder).filter((_, index) => !missing.has(index)));
    expect(decoder.progress.received).toBe(24);
    expect(await decoder.tryFinish()).toBeNull();

    const parity = parityFrames(encoder, 160);
    let used = 0;
    for (const frame of parity) {
      const result = decoder.addFrame(frame);
      expect(result.state).not.toBe('ignored');
      used++;
      if (decoder.progress.received === encoder.sourceCount) break;
    }
    expect(used).toBeGreaterThan(0);
    expect(used).toBeLessThan(parity.length);
    expect(decoder.progress.received).toBe(encoder.sourceCount);
    expect(await decoder.tryFinish()).toEqual(data);
  });

  it('solves anchored parity cycles when degree-one peeling stalls', async () => {
    const data = pattern(128, 101);
    const encoder = await makeEncoder(data);
    const decoder = new FountainDecoder();
    decoder.addFrame(encoder.frameAt(0));
    decoder.addFrame(systematicFrames(encoder)[0]);
    const equations = [[1, 2], [2, 3], [0, 1, 2, 3]];
    for (const [seed, indices] of equations.entries()) {
      const value = new Uint8Array(CHUNK_SIZE);
      for (const index of indices) {
        for (let offset = 0; offset < CHUNK_SIZE; offset++) value[offset] ^= data[index * CHUNK_SIZE + offset];
      }
      const body = new Uint8Array(2 + indices.length * 2 + CHUNK_SIZE);
      const view = new DataView(body.buffer);
      view.setUint16(0, indices.length, false);
      indices.forEach((index, offset) => view.setUint16(2 + offset * 2, index, false));
      body.set(value, 2 + indices.length * 2);
      const base = replaceBody(encoder.frameAt(2), body);
      const frame = mutateFrame(base, bytes => {
        new DataView(bytes.buffer).setUint32(13, seed, false);
      }, true);
      const result = decoder.addFrame(frame);
      expect(result.error).toBeUndefined();
      expect(result.state).toBe(seed === 2 ? 'complete' : 'data');
    }
    expect(decoder.progress.received).toBe(4);
    expect(await decoder.tryFinish()).toEqual(data);
  });

  it('recovers a large default-chunk stream with regular camera drops', async () => {
    const sourceCount = 300;
    const data = pattern(sourceCount * 640, 83);
    const encoder = await createFountainEncoder(data, { transferId: TRANSFER_ID });
    expect(encoder.chunkSize).toBe(640);
    expect(encoder.sourceCount).toBe(sourceCount);
    const decoder = new FountainDecoder();
    let dropped = 0;
    let frames = 0;
    for (let index = 0; index < 3000 && !decoder.progress.complete; index++) {
      if (index > 0 && index % 4 === 3) { dropped++; continue; }
      const result = decoder.addFrame(encoder.frameAt(index));
      expect(result.state).not.toBe('ignored');
      frames++;
    }
    expect(dropped).toBeGreaterThan(0);
    expect(frames).toBeLessThan(3000);
    expect(decoder.progress).toMatchObject({ total: sourceCount, received: sourceCount, complete: true });
    expect(await decoder.tryFinish()).toEqual(data);
  });

  it('keeps sampled large-transfer frames within real H-level QR capacity', async () => {
    const cases = [
      { data: new Uint8Array(300 * 640), chunkSize: undefined },
      { data: new Uint8Array(100 * 900), chunkSize: 900 },
      { data: new Uint8Array(2400 * CHUNK_SIZE), chunkSize: CHUNK_SIZE }
    ];
    for (const { data, chunkSize } of cases) {
      const encoder = await createFountainEncoder(data, { transferId: TRANSFER_ID, chunkSize });
      let longest = '';
      let longestIndex = 0;
      for (let index = 0; index < 6000; index++) {
        const frame = encoder.frameAt(index);
        expect(frame.length).toBeLessThanOrEqual(1273);
        if (frame.length > longest.length) { longest = frame; longestIndex = index; }
      }
      if (chunkSize !== CHUNK_SIZE) expect(longest.length).toBeGreaterThan(900);
      for (const index of [0, 1, longestIndex]) {
        const qr = qrcode(0, 'H');
        qr.addData(encoder.frameAt(index));
        expect(() => qr.make()).not.toThrow();
      }
    }
  });

  it('buffers out-of-order data and parity until metadata arrives late', async () => {
    const data = pattern(80, 31);
    const encoder = await makeEncoder(data);
    const decoder = new FountainDecoder();
    const frames = [...parityFrames(encoder, 12), ...systematicFrames(encoder)].reverse();
    const results = feed(decoder, frames);
    expect(results.every(result => result.state === 'data')).toBe(true);
    expect(decoder.meta).toBeNull();
    expect(decoder.progress.pending).toBe(frames.length);
    expect(await decoder.tryFinish()).toBeNull();
    expect(decoder.addFrame(encoder.frameAt(0)).state).toBe('metadata');
    expect(decoder.progress.received).toBe(encoder.sourceCount);
    expect(await decoder.tryFinish()).toEqual(data);
  });

  it('deduplicates metadata, systematic and parity frames', async () => {
    const encoder = await makeEncoder(pattern(96));
    const decoder = new FountainDecoder();
    const metadata = encoder.frameAt(0);
    const systematic = systematicFrames(encoder)[0];
    const parity = parityFrames(encoder, 1)[0];
    expect(decoder.addFrame(metadata).state).toBe('metadata');
    expect(decoder.addFrame(systematic).state).toBe('data');
    expect(decoder.addFrame(parity).state).toBe('data');
    expect(decoder.addFrame(metadata).state).toBe('duplicate');
    expect(decoder.addFrame(systematic).state).toBe('duplicate');
    expect(decoder.addFrame(parity).state).toBe('duplicate');
    expect(decoder.progress.frames).toBe(3);
  });

  it('rejects corrupted headers, bodies and lengths without poisoning the session', async () => {
    const data = pattern(65, 41);
    const encoder = await makeEncoder(data);
    const decoder = new FountainDecoder();
    const badMagic = mutateFrame(encoder.frameAt(0), bytes => { bytes[0] ^= 0xff; });
    const badBody = mutateFrame(systematicFrames(encoder)[0], bytes => { bytes[bytes.length - 1] ^= 0x01; });
    const badLength = mutateFrame(encoder.frameAt(0), bytes => { bytes[17] = 0xff; bytes[18] = 0xff; });
    for (const frame of [badMagic, badBody, badLength]) {
      const result = decoder.addFrame(frame);
      expect(result.state).toBe('ignored');
      expect(result.error).toBeTruthy();
    }
    expect(decoder.addFrame('A'.repeat(9000)).state).toBe('ignored');
    expect(decoder.addFrame(encoder.frameAt(0)).state).toBe('metadata');

    const invalidIndex = mutateFrame(systematicFrames(encoder)[0], bytes => {
      new DataView(bytes.buffer).setUint16(HEADER_BYTES, 99, false);
    }, true);
    expect(decoder.addFrame(invalidIndex)).toMatchObject({ state: 'ignored' });
    const zeroDegree = replaceBody(encoder.frameAt(2), new Uint8Array([0, 0]));
    const zeroDegreeResult = decoder.addFrame(zeroDegree);
    expect(zeroDegreeResult.state).toBe('ignored');
    expect(zeroDegreeResult.error).toMatch(/zero-degree equation/);
    feed(decoder, systematicFrames(encoder));
    expect(await decoder.tryFinish()).toEqual(data);
  });

  it('rejects SHA mismatches from tampered metadata and CRC-valid tampered data', async () => {
    const data = pattern(70, 53);
    const encoder = await makeEncoder(data);
    const badMetadataDecoder = new FountainDecoder();
    const tamperedMeta = { ...encoder.meta, sha256: '0'.repeat(64) };
    const metadataFrame = replaceBody(encoder.frameAt(0), new TextEncoder().encode(JSON.stringify(tamperedMeta)));
    expect(badMetadataDecoder.addFrame(metadataFrame).state).toBe('metadata');
    feed(badMetadataDecoder, systematicFrames(encoder));
    expect(await badMetadataDecoder.tryFinish()).toBeNull();

    const badDataDecoder = new FountainDecoder();
    const frames = systematicFrames(encoder);
    frames[1] = mutateFrame(frames[1], bytes => { bytes[HEADER_BYTES + 2] ^= 0x80; }, true);
    badDataDecoder.addFrame(encoder.frameAt(0));
    const results = feed(badDataDecoder, frames);
    expect(results.every(result => result.state !== 'ignored')).toBe(true);
    expect(results[results.length - 1].state).toBe('complete');
    expect(await badDataDecoder.tryFinish()).toBeNull();
  });

  it('surfaces a nonzero zero-degree equation and keeps valid systematic data usable', async () => {
    const data = new Uint8Array(64);
    const encoder = await makeEncoder(data);
    const decoder = new FountainDecoder();
    decoder.addFrame(encoder.frameAt(0));
    decoder.addFrame(systematicFrames(encoder)[0]);
    const body = new Uint8Array(4 + CHUNK_SIZE);
    const view = new DataView(body.buffer);
    view.setUint16(0, 1, false);
    view.setUint16(2, 0, false);
    body[4] = 1;
    const forged = replaceBody(encoder.frameAt(2), body);
    const result = decoder.addFrame(forged);
    expect(result.state).toBe('data');
    expect(result.error).toMatch(/inconsistent zero-degree equation/);
    decoder.addFrame(systematicFrames(encoder)[1]);
    expect(await decoder.tryFinish()).toEqual(data);
  });

  it('validates metadata fields and transfer ID consistency', async () => {
    const encoder = await makeEncoder(pattern(64, 67));
    const decoder = new FountainDecoder();
    const invalidMetadata = [
      { ...encoder.meta, v: 2 },
      { ...encoder.meta, chunks: 3 },
      { ...encoder.meta, size: 65 },
      { ...encoder.meta, chunkSize: 31 },
      { ...encoder.meta, id: 'fedcba9876543210' },
      { ...encoder.meta, sha256: encoder.meta.sha256.toUpperCase() },
      { ...encoder.meta, sender: 'x'.repeat(81) },
      { ...encoder.meta, label: 'x'.repeat(161) }
    ];
    for (const metadata of invalidMetadata) {
      const frame = replaceBody(encoder.frameAt(0), new TextEncoder().encode(JSON.stringify(metadata)));
      const result = decoder.addFrame(frame);
      expect(result.state).toBe('ignored');
      expect(result.error).not.toMatch(/CRC32/);
    }
    expect(decoder.meta).toBeNull();
    expect(decoder.addFrame(encoder.frameAt(0)).state).toBe('metadata');
    const other = await makeEncoder(pattern(64), CHUNK_SIZE, 'fedcba9876543210');
    expect(decoder.addFrame(systematicFrames(other)[0])).toMatchObject({ state: 'ignored' });
    const unbound = new FountainDecoder();
    const malformedOther = { ...other.meta, chunks: 99 };
    const malformedFrame = replaceBody(other.frameAt(0), new TextEncoder().encode(JSON.stringify(malformedOther)));
    expect(unbound.addFrame(malformedFrame).state).toBe('ignored');
    expect(unbound.addFrame(encoder.frameAt(0)).state).toBe('metadata');
    feed(decoder, systematicFrames(encoder));
    expect(await decoder.tryFinish()).toEqual(pattern(64, 67));
  });

  it('treats a systematic frame redundant after parity recovered that source', async () => {
    const data = new Uint8Array([9, 8, 7]);
    const encoder = await makeEncoder(data);
    const decoder = new FountainDecoder();
    decoder.addFrame(encoder.frameAt(0));
    expect(decoder.addFrame(parityFrames(encoder, 1)[0]).state).toBe('complete');
    expect(decoder.addFrame(systematicFrames(encoder)[0]).state).toBe('duplicate');
    expect(await decoder.tryFinish()).toEqual(data);
  });

  it('caps unresolved parity equations after metadata at 5000', async () => {
    const encoder = await makeEncoder(pattern(65, 71));
    const decoder = new FountainDecoder();
    decoder.addFrame(encoder.frameAt(0));
    const body = new Uint8Array(6 + CHUNK_SIZE);
    const bodyView = new DataView(body.buffer);
    bodyView.setUint16(0, 2, false);
    bodyView.setUint16(2, 0, false);
    bodyView.setUint16(4, 1, false);
    const base = replaceBody(encoder.frameAt(2), body);
    for (let seed = 0; seed < 5000; seed++) {
      const frame = mutateFrame(base, bytes => {
        new DataView(bytes.buffer).setUint32(13, seed, false);
      }, true);
      const result = decoder.addFrame(frame);
      if (seed === 0) expect(result).toEqual({ state: 'data' });
    }
    expect(decoder.progress.pending).toBe(5000);
    const overflow = mutateFrame(base, bytes => {
      new DataView(bytes.buffer).setUint32(13, 5000, false);
    }, true);
    expect(decoder.addFrame(overflow)).toMatchObject({ state: 'ignored' });
    expect(decoder.addFrame(overflow).error).toMatch(/pending frame limit/);
  });

  it('enforces encoder and pending-frame bounds', async () => {
    await expect(createFountainEncoder(new Uint8Array(1), { chunkSize: 31 })).rejects.toThrow(/chunkSize/);
    await expect(createFountainEncoder(new Uint8Array(1), { chunkSize: 901 })).rejects.toThrow(/chunkSize/);
    await expect(createFountainEncoder(new Uint8Array(1), { chunkSize: 32.5 })).rejects.toThrow(/chunkSize/);
    await expect(createFountainEncoder(new Uint8Array(1), { chunkSize: null as unknown as number })).rejects.toThrow(/chunkSize/);
    await expect(createFountainEncoder(new Uint8Array(1), { transferId: TRANSFER_ID.toUpperCase() })).rejects.toThrow(/transferId/);
    await expect(createFountainEncoder(new Uint8Array(1), { transferId: null as unknown as string })).rejects.toThrow(/transferId/);
    expect((await createFountainEncoder(new Uint8Array(1))).meta.id).toMatch(/^[0-9a-f]{16}$/);
    await expect(createFountainEncoder(new Uint8Array(2 * 1024 * 1024 + 1))).rejects.toThrow(/payload/);
    await expect(createFountainEncoder(new Uint8Array(CHUNK_SIZE * 4096 + 1), { chunkSize: CHUNK_SIZE })).rejects.toThrow(/source block/);

    const bounded = await createFountainEncoder(new Uint8Array(1), {
      transferId: TRANSFER_ID,
      sender: 's'.repeat(100),
      label: 'l'.repeat(200)
    });
    expect(bounded.meta.sender).toHaveLength(80);
    expect(bounded.meta.label).toHaveLength(160);
    expect(bounded.chunkSize).toBe(640);
    expect(() => bounded.frameAt(-1)).toThrow(/frame index/);
    expect(() => bounded.frameAt(1.5)).toThrow(/frame index/);
    expect((await makeEncoder(new Uint8Array(CHUNK_SIZE * 4096))).sourceCount).toBe(4096);
    expect((await createFountainEncoder(new Uint8Array(2 * 1024 * 1024))).sourceCount).toBe(3277);

    const encoder = await makeEncoder(new Uint8Array([1, 2, 3]));
    const decoder = new FountainDecoder();
    const parity = parityFrames(encoder, 5001);
    for (let i = 0; i < 5000; i++) decoder.addFrame(parity[i]);
    expect(decoder.progress.pending).toBe(5000);
    expect(decoder.addFrame(parity[5000])).toMatchObject({ state: 'ignored' });
    expect(decoder.addFrame(parity[5000]).error).toMatch(/pending frame limit/);
    decoder.addFrame(encoder.frameAt(0));
    expect(await decoder.tryFinish()).toEqual(new Uint8Array([1, 2, 3]));
  });
});
