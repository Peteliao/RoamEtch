// Offline fountain coding for rotating QR transfers. The input is already
// compressed; this module only adds erasure coding and an integrity envelope.

const MAGIC = new Uint8Array([0x52, 0x46, 0x54, 0x31]); // RFT1
const HEADER_BYTES = 23;
const CRC_OFFSET = 19;
const MAX_DATA_BYTES = 2 * 1024 * 1024;
const MAX_SOURCE_BLOCKS = 4096;
const MAX_PENDING_FRAMES = 5000;
const MIN_CHUNK_SIZE = 32;
const MAX_CHUNK_SIZE = 900;
const DEFAULT_CHUNK_SIZE = 640;
const QR_MAX_TEXT_LENGTH = 1273;
const QR_MAX_BINARY_BYTES = 954;
const MAX_BODY_BYTES = QR_MAX_BINARY_BYTES - HEADER_BYTES;
const MAX_METADATA_BYTES = MAX_BODY_BYTES;
const METADATA_PERIOD = 8;
const FRAME_INTERVAL_MS = 200;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export type FountainMeta = {
  v: 1;
  id: string;
  size: number;
  sha256: string;
  chunks: number;
  chunkSize: number;
  sender?: string;
  label?: string;
};

export type FountainProgress = {
  received: number;
  total: number;
  missing: number;
  pending: number;
  frames: number;
  complete: boolean;
};

export type FountainAddResult = {
  state: 'metadata' | 'data' | 'duplicate' | 'ignored' | 'complete';
  error?: string;
};

export type FountainEncoderOptions = {
  transferId?: string;
  sender?: string;
  label?: string;
  chunkSize?: number;
};

type Envelope = {
  id: string;
  kind: 0 | 1 | 2;
  seed: number;
  body: Uint8Array;
  checksum: number;
};

type PendingFrame = Pick<Envelope, 'id' | 'kind' | 'seed' | 'body' | 'checksum'>;

// Data bodies are u16 source index + bytes (systematic), or u16 degree +
// sorted u16 source indices + chunkSize bytes of XOR data (parity).
type ParsedData =
  | { kind: 1; index: number; payload: Uint8Array }
  | { kind: 2; indices: number[]; payload: Uint8Array };

type Equation = {
  indices: number[];
  value: Uint8Array;
  active: boolean;
  queued: boolean;
};

type FrameIdentity = {
  bodyLength: number;
  checksum: number;
};

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < CRC32_TABLE.length; i++) {
  let value = i;
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  CRC32_TABLE[i] = value >>> 0;
}

function crc32(bytes: Uint8Array, initial = 0): number {
  let crc = (initial ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toHex(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i++) result += bytes[i].toString(16).padStart(2, '0');
  return result;
}

function fromHex(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto SHA-256 is unavailable');
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes.slice()));
  return toHex(digest);
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    const part = bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length));
    for (let i = 0; i < part.length; i++) binary += String.fromCharCode(part[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(text)) throw new Error('frame is not base64url');
  const unpadded = text.replace(/=+$/, '');
  if (unpadded.length % 4 === 1 || (text.includes('=') && text.length % 4 !== 0)) {
    throw new Error('invalid base64url padding');
  }
  const normalized = unpadded.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(unpadded.length / 4) * 4, '='));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (base64UrlEncode(bytes) !== unpadded) throw new Error('non-canonical base64url frame');
  return bytes;
}

function makeEnvelope(id: string, kind: 0 | 1 | 2, seed: number, body: Uint8Array): string {
  if (body.length > 0xffff) throw new Error('frame body is too large');
  const bytes = new Uint8Array(HEADER_BYTES + body.length);
  const view = new DataView(bytes.buffer);
  bytes.set(MAGIC, 0);
  bytes.set(fromHex(id), 4);
  bytes[12] = kind;
  view.setUint32(13, seed >>> 0, false);
  view.setUint16(17, body.length, false);
  bytes.set(body, HEADER_BYTES);
  view.setUint32(CRC_OFFSET, crc32(body, crc32(bytes.subarray(0, CRC_OFFSET))), false);
  const text = base64UrlEncode(bytes);
  if (text.length > QR_MAX_TEXT_LENGTH) throw new Error('frame exceeds QR capacity');
  return text;
}

function parseEnvelope(text: string): Envelope {
  if (typeof text !== 'string') throw new Error('frame must be text');
  if (text.length > QR_MAX_TEXT_LENGTH) throw new Error('frame text is too large');
  const bytes = base64UrlDecode(text);
  if (bytes.length < HEADER_BYTES) throw new Error('frame header is truncated');
  for (let i = 0; i < MAGIC.length; i++) {
    if (bytes[i] !== MAGIC[i]) throw new Error('invalid frame magic');
  }
  const kind = bytes[12];
  if (kind !== 0 && kind !== 1 && kind !== 2) throw new Error('invalid frame kind');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const seed = view.getUint32(13, false);
  const bodyLength = view.getUint16(17, false);
  if (bodyLength > MAX_BODY_BYTES) throw new Error('frame body length exceeds the protocol bound');
  if (bytes.length !== HEADER_BYTES + bodyLength) throw new Error('frame body length is inconsistent');
  const body = bytes.slice(HEADER_BYTES);
  const checksum = view.getUint32(CRC_OFFSET, false);
  if (crc32(body, crc32(bytes.subarray(0, CRC_OFFSET))) !== checksum) throw new Error('frame CRC32 mismatch');
  return { id: toHex(bytes.subarray(4, 12)), kind, seed, body, checksum };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function parseMetadata(envelope: Envelope): FountainMeta {
  if (envelope.seed !== 0) throw new Error('metadata seed must be zero');
  if (envelope.body.length > MAX_METADATA_BYTES) throw new Error('metadata body is too large');
  let raw: unknown;
  try {
    raw = JSON.parse(textDecoder.decode(envelope.body));
  } catch {
    throw new Error('metadata is not valid UTF-8 JSON');
  }
  if (!isRecord(raw) || raw.v !== 1) throw new Error('unsupported metadata version');
  if (typeof raw.id !== 'string' || !/^[0-9a-f]{16}$/.test(raw.id) || raw.id !== envelope.id) {
    throw new Error('metadata transfer ID is invalid or inconsistent');
  }
  if (typeof raw.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(raw.sha256)) {
    throw new Error('metadata SHA-256 is invalid');
  }
  const size = raw.size;
  const chunks = raw.chunks;
  const chunkSize = raw.chunkSize;
  if (!Number.isSafeInteger(size) || (size as number) < 0 || (size as number) > MAX_DATA_BYTES) {
    throw new Error('metadata size is out of bounds');
  }
  if (!Number.isSafeInteger(chunkSize) || (chunkSize as number) < MIN_CHUNK_SIZE || (chunkSize as number) > MAX_CHUNK_SIZE) {
    throw new Error('metadata chunkSize is out of bounds');
  }
  if (!Number.isSafeInteger(chunks) || (chunks as number) < 0 || (chunks as number) > MAX_SOURCE_BLOCKS) {
    throw new Error('metadata chunk count is out of bounds');
  }
  if (chunks !== Math.ceil((size as number) / (chunkSize as number))) {
    throw new Error('metadata chunk count is inconsistent with size and chunkSize');
  }
  const meta: FountainMeta = {
    v: 1,
    id: raw.id,
    size: size as number,
    sha256: raw.sha256,
    chunks: chunks as number,
    chunkSize: chunkSize as number
  };
  if (Object.prototype.hasOwnProperty.call(raw, 'sender')) {
    if (typeof raw.sender !== 'string' || raw.sender.length > 80) {
      throw new Error('metadata sender exceeds 80 characters');
    }
    meta.sender = raw.sender;
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'label')) {
    if (typeof raw.label !== 'string' || raw.label.length > 160) {
      throw new Error('metadata label exceeds 160 characters');
    }
    meta.label = raw.label;
  }
  return meta;
}

function parseData(envelope: Envelope, meta: FountainMeta | null): ParsedData {
  const body = envelope.body;
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  if (envelope.kind === 1) {
    if (envelope.seed !== 0) throw new Error('systematic seed must be zero');
    if (body.length < 3 || body.length > MAX_CHUNK_SIZE + 2) throw new Error('invalid systematic body length');
    const index = view.getUint16(0, false);
    const limit = meta ? meta.chunks : MAX_SOURCE_BLOCKS;
    if (index >= limit) throw new Error('systematic source index is out of bounds');
    const payload = body.slice(2);
    if (meta) {
      const expected = index === meta.chunks - 1
        ? meta.size - index * meta.chunkSize
        : meta.chunkSize;
      if (payload.length !== expected) throw new Error('systematic payload length is inconsistent');
    }
    return { kind: 1, index, payload };
  }
  if (body.length < 2) throw new Error('parity body is truncated');
  const degree = view.getUint16(0, false);
  if (degree === 0) throw new Error('inconsistent zero-degree equation: parity degree must be at least 1');
  if (degree > (meta ? meta.chunks : MAX_SOURCE_BLOCKS)) {
    throw new Error('parity degree is out of bounds');
  }
  const indicesLength = 2 + degree * 2;
  if (body.length <= indicesLength || body.length - indicesLength > MAX_CHUNK_SIZE) {
    throw new Error('invalid parity body length');
  }
  const indices: number[] = [];
  for (let i = 0; i < degree; i++) {
    const index = view.getUint16(2 + i * 2, false);
    if (index >= (meta ? meta.chunks : MAX_SOURCE_BLOCKS)) throw new Error('parity source index is out of bounds');
    if (i > 0 && index <= indices[i - 1]) throw new Error('parity source indices must be unique and ordered');
    indices.push(index);
  }
  const payload = body.slice(indicesLength);
  if (meta && payload.length !== meta.chunkSize) throw new Error('parity payload length is inconsistent');
  return { kind: 2, indices, payload };
}

function frameKey(envelope: Envelope): string {
  if (envelope.kind === 0) return `${envelope.id}:metadata`;
  if (envelope.kind === 1) {
    return `${envelope.id}:systematic:${new DataView(
      envelope.body.buffer, envelope.body.byteOffset, envelope.body.byteLength
    ).getUint16(0, false)}`;
  }
  return `${envelope.id}:parity:${envelope.seed}`;
}

// xmur3 supplies a stable 32-bit hash; mulberry32 supplies the sampling stream.
// Each parity equation starts a new stream from transferId + its wire seed.
function hashSeed(text: string): number {
  let hash = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 3432918353);
    hash = (hash << 13) | (hash >>> 19);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  return (hash ^ (hash >>> 16)) >>> 0;
}

function randomGenerator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

function robustSolitonCdf(sourceCount: number, maximumDegree: number): Float64Array {
  if (sourceCount === 0) return new Float64Array(0);
  if (sourceCount === 1) return new Float64Array([1]);
  const degreeLimit = Math.min(sourceCount, maximumDegree);
  const robust = 0.1 * Math.log(sourceCount / 0.5);
  const ideal = new Float64Array(degreeLimit);
  ideal[0] = 1 / sourceCount;
  for (let degree = 2; degree <= degreeLimit; degree++) ideal[degree - 1] = 1 / (degree * (degree - 1));
  const cdf = new Float64Array(degreeLimit);
  const cutoff = Math.floor(sourceCount / robust);
  let sum = 0;
  for (let degree = 1; degree <= degreeLimit; degree++) {
    const tau = degree < cutoff
      ? robust / degree
      : degree === cutoff ? robust / cutoff : 0;
    sum += ideal[degree - 1] + tau;
    cdf[degree - 1] = sum;
  }
  for (let i = 0; i < cdf.length; i++) cdf[i] /= sum;
  cdf[cdf.length - 1] = 1;
  return cdf;
}

function maximumParityDegree(chunkSize: number, sourceCount: number): number {
  const bodyLimit = MAX_BODY_BYTES - chunkSize - 2;
  return Math.max(1, Math.min(sourceCount, 64, Math.floor(bodyLimit / 2)));
}

function parityIndices(transferId: string, seed: number, sourceCount: number, cdf: Float64Array): number[] {
  if (sourceCount === 1) return [0];
  const random = randomGenerator(hashSeed(`${transferId}:${seed >>> 0}`));
  const sample = random();
  let low = 0;
  let high = cdf.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sample < cdf[middle]) high = middle;
    else low = middle + 1;
  }
  const degree = low + 1;
  if (degree === sourceCount) return Array.from({ length: sourceCount }, (_, index) => index);
  const pool = new Uint16Array(sourceCount);
  for (let i = 0; i < sourceCount; i++) pool[i] = i;
  const selected = new Array<number>(degree);
  for (let i = 0; i < degree; i++) {
    const other = i + Math.floor(random() * (sourceCount - i));
    const temporary = pool[i];
    pool[i] = pool[other];
    pool[other] = temporary;
    selected[i] = pool[i];
  }
  selected.sort((a, b) => a - b);
  return selected;
}

function validateChunkSize(chunkSize: number): void {
  if (!Number.isInteger(chunkSize) || chunkSize < MIN_CHUNK_SIZE || chunkSize > MAX_CHUNK_SIZE) {
    throw new RangeError(`chunkSize must be an integer from ${MIN_CHUNK_SIZE} to ${MAX_CHUNK_SIZE}`);
  }
}

function boundedText(value: string | undefined, maximum: number, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new TypeError(`${name} must be a string`);
  return value.slice(0, maximum);
}

function newTransferId(): string {
  if (!globalThis.crypto?.getRandomValues) throw new Error('Web Crypto random values are unavailable');
  return toHex(globalThis.crypto.getRandomValues(new Uint8Array(8)));
}

function xorInto(target: Uint8Array, source: Uint8Array): void {
  for (let i = 0; i < target.length; i++) target[i] ^= source[i];
}

function isZero(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) if (bytes[i] !== 0) return false;
  return true;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class FountainEncoder {
  readonly chunkSize: number;
  readonly sourceCount: number;
  readonly frameIntervalMs = FRAME_INTERVAL_MS;
  private readonly transferId: string;
  private readonly blocks: Uint8Array[];
  private readonly metadata: FountainMeta;
  private readonly metadataFrame: string;
  private readonly degreeCdf: Float64Array;

  /** @internal Use createFountainEncoder so hashing and validation happen first. */
  constructor(metadata: FountainMeta, blocks: Uint8Array[]) {
    this.chunkSize = metadata.chunkSize;
    this.sourceCount = blocks.length;
    this.transferId = metadata.id;
    this.blocks = blocks;
    this.metadata = Object.freeze({ ...metadata });
    this.metadataFrame = makeEnvelope(metadata.id, 0, 0, textEncoder.encode(JSON.stringify(metadata)));
    this.degreeCdf = robustSolitonCdf(this.sourceCount, maximumParityDegree(this.chunkSize, this.sourceCount));
  }

  get meta(): FountainMeta {
    return { ...this.metadata };
  }

  frameAt(index: number): string {
    if (!Number.isSafeInteger(index) || index < 0) throw new RangeError('frame index must be a non-negative safe integer');
    if (this.sourceCount === 0 || index === 0 || index % METADATA_PERIOD === 0) return this.metadataFrame;
    // Metadata occupies index zero and every METADATA_PERIOD-th index after it.
    const position = index - 1 - Math.floor(index / METADATA_PERIOD);
    if (position < this.sourceCount * 2) {
      if (position % 2 === 0) return this.systematicFrame(position / 2);
      return this.parityFrame((position - 1) / 2);
    }
    // Replay source frames so a camera cannot permanently miss one during the first pass.
    const cycle = position - this.sourceCount * 2;
    if (cycle % 2 === 0) return this.systematicFrame((cycle / 2) % this.sourceCount);
    return this.parityFrame(this.sourceCount + Math.floor(cycle / 2));
  }

  private systematicFrame(index: number): string {
    const block = this.blocks[index];
    const length = Math.min(this.chunkSize, this.metadata.size - index * this.chunkSize);
    const body = new Uint8Array(2 + length);
    new DataView(body.buffer).setUint16(0, index, false);
    body.set(block.subarray(0, length), 2);
    return makeEnvelope(this.transferId, 1, 0, body);
  }

  private parityFrame(parityIndex: number): string {
    const seed = parityIndex >>> 0;
    const indices = parityIndices(this.transferId, seed, this.sourceCount, this.degreeCdf);
    const value = new Uint8Array(this.chunkSize);
    for (const index of indices) xorInto(value, this.blocks[index]);
    const body = new Uint8Array(2 + indices.length * 2 + value.length);
    const view = new DataView(body.buffer);
    view.setUint16(0, indices.length, false);
    for (let i = 0; i < indices.length; i++) view.setUint16(2 + i * 2, indices[i], false);
    body.set(value, 2 + indices.length * 2);
    return makeEnvelope(this.transferId, 2, seed, body);
  }
}

export async function createFountainEncoder(
  data: Uint8Array,
  options: FountainEncoderOptions = {}
): Promise<FountainEncoder> {
  if (!(data instanceof Uint8Array)) throw new TypeError('data must be a Uint8Array');
  if (data.byteLength > MAX_DATA_BYTES) throw new RangeError(`encoded payload exceeds ${MAX_DATA_BYTES} bytes`);
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('options must be an object');
  const chunkSize = options.chunkSize === undefined ? DEFAULT_CHUNK_SIZE : options.chunkSize;
  validateChunkSize(chunkSize);
  const sourceCount = Math.ceil(data.byteLength / chunkSize);
  if (sourceCount > MAX_SOURCE_BLOCKS) throw new RangeError(`source block count exceeds ${MAX_SOURCE_BLOCKS}`);
  const transferId = options.transferId === undefined ? newTransferId() : options.transferId;
  if (typeof transferId !== 'string' || !/^[0-9a-f]{16}$/.test(transferId)) {
    throw new TypeError('transferId must be 16 lowercase hexadecimal characters');
  }
  const sender = boundedText(options.sender, 80, 'sender');
  const label = boundedText(options.label, 160, 'label');
  const owned = data.slice();
  const metadata: FountainMeta = {
    v: 1,
    id: transferId,
    size: owned.byteLength,
    sha256: await sha256Hex(owned),
    chunks: sourceCount,
    chunkSize
  };
  if (sender !== undefined) metadata.sender = sender;
  if (label !== undefined) metadata.label = label;
  const blocks: Uint8Array[] = [];
  for (let offset = 0; offset < owned.byteLength; offset += chunkSize) {
    const block = new Uint8Array(chunkSize);
    block.set(owned.subarray(offset, Math.min(offset + chunkSize, owned.byteLength)));
    blocks.push(block);
  }
  return new FountainEncoder(metadata, blocks);
}

export class FountainDecoder {
  private metadata: FountainMeta | null = null;
  private transferId: string | null = null;
  private blocks: Array<Uint8Array | null> = [];
  private known: boolean[] = [];
  private received = 0;
  private pendingFrames: PendingFrame[] = [];
  private equations = new Set<Equation>();
  private adjacency: Array<Set<Equation>> = [];
  private peelQueue: Equation[] = [];
  private seen = new Map<string, FrameIdentity>();
  private uniqueFrames = 0;
  private operationError: string | null = null;
  private cached: Uint8Array | null = null;
  private finishPromise: Promise<Uint8Array | null> | null = null;
  private checksumFailed = false;

  get meta(): FountainMeta | null {
    return this.metadata ? { ...this.metadata } : null;
  }

  get progress(): FountainProgress {
    const total = this.metadata?.chunks ?? 0;
    return {
      received: this.received,
      total,
      missing: Math.max(0, total - this.received),
      pending: this.pendingFrames.length + this.equations.size,
      frames: this.uniqueFrames,
      complete: !!this.metadata && this.received === total && !this.checksumFailed
    };
  }

  addFrame(text: string): FountainAddResult {
    if (this.cached) return { state: 'complete' };
    if (this.checksumFailed) return { state: 'ignored', error: 'SHA-256 verification failed' };
    let envelope: Envelope;
    try {
      envelope = parseEnvelope(text);
    } catch (error) {
      return { state: 'ignored', error: errorMessage(error) };
    }
    if (this.transferId && envelope.id !== this.transferId) {
      return { state: 'ignored', error: 'frame transfer ID does not match this session' };
    }
    this.operationError = null;
    try {
      if (envelope.kind === 0 && this.metadata && envelope.id !== this.metadata.id) {
        return { state: 'ignored', error: 'metadata transfer ID does not match this session' };
      }
      if (envelope.kind === 0) return this.addMetadata(envelope);
      const parsed = parseData(envelope, this.metadata);
      this.transferId ??= envelope.id;
      const key = frameKey(envelope);
      if (this.checkDuplicate(key, envelope)) return { state: 'duplicate' };
      if (!this.metadata) {
        if (this.pendingFrames.length >= MAX_PENDING_FRAMES) {
          throw new Error(`pending frame limit of ${MAX_PENDING_FRAMES} exceeded`);
        }
        this.pendingFrames.push(envelope);
        this.register(key, envelope);
        return { state: 'data' };
      }
      const redundant = parsed.kind === 1 && this.known[parsed.index];
      const receivedBefore = this.received;
      this.acceptData(parsed);
      this.register(key, envelope);
      if (redundant) return { state: 'duplicate' };
      this.drainPeel();
      if (this.received === receivedBefore) this.reduceCycles();
      return this.acceptedResult();
    } catch (error) {
      return { state: 'ignored', error: errorMessage(error) };
    }
  }

  async tryFinish(): Promise<Uint8Array | null> {
    if (this.cached) return this.cached.slice();
    if (this.checksumFailed || !this.metadata || this.received !== this.metadata.chunks) return null;
    if (!this.finishPromise) this.finishPromise = this.verifyAndCache();
    const result = await this.finishPromise;
    return result ? result.slice() : null;
  }

  private addMetadata(envelope: Envelope): FountainAddResult {
    const metadata = parseMetadata(envelope);
    const key = frameKey(envelope);
    if (this.checkDuplicate(key, envelope)) return { state: 'duplicate' };
    if (this.metadata) return { state: 'duplicate' };
    this.transferId ??= envelope.id;
    this.metadata = metadata;
    this.blocks = Array.from({ length: metadata.chunks }, () => null);
    this.known = Array.from({ length: metadata.chunks }, () => false);
    this.adjacency = Array.from({ length: metadata.chunks }, () => new Set<Equation>());
    this.register(key, envelope);
    const pending = this.pendingFrames;
    this.pendingFrames = [];
    // Prefer authoritative systematic frames when a whole batch arrives before metadata.
    pending.sort((a, b) => a.kind - b.kind);
    for (const frame of pending) {
      try {
        const receivedBefore = this.received;
        this.acceptData(parseData(frame, metadata));
        this.drainPeel();
        if (this.received === receivedBefore) this.reduceCycles();
      } catch (error) {
        this.unregister(frameKey(frame));
        this.noteError(`ignored pending frame: ${errorMessage(error)}`);
      }
    }
    return this.operationError
      ? { state: 'metadata', error: this.operationError }
      : { state: 'metadata' };
  }

  private checkDuplicate(key: string, envelope: Envelope): boolean {
    const previous = this.seen.get(key);
    if (!previous) return false;
    if (previous.bodyLength === envelope.body.length && previous.checksum === envelope.checksum) return true;
    throw new Error('conflicting frame for the same equation');
  }

  private register(key: string, envelope: Envelope): void {
    this.seen.set(key, { bodyLength: envelope.body.length, checksum: envelope.checksum });
    this.uniqueFrames++;
  }

  private unregister(key: string): void {
    if (this.seen.delete(key)) this.uniqueFrames--;
  }

  private acceptData(parsed: ParsedData): void {
    const metadata = this.metadata!;
    if (parsed.kind === 1) {
      if (this.known[parsed.index]) {
        const existing = this.blocks[parsed.index]!;
        let same = true;
        for (let i = 0; i < parsed.payload.length; i++) {
          if (existing[i] !== parsed.payload[i]) { same = false; break; }
        }
        if (!same) throw new Error(`conflicting systematic data for source block ${parsed.index}`);
        return;
      }
      const block = new Uint8Array(metadata.chunkSize);
      block.set(parsed.payload);
      this.markSource(parsed.index, block);
      return;
    }
    const value = parsed.payload;
    const unresolved: number[] = [];
    for (const index of parsed.indices) {
      const block = this.blocks[index];
      if (block) xorInto(value, block);
      else unresolved.push(index);
    }
    if (unresolved.length === 0) {
      if (!isZero(value)) {
        this.noteError('inconsistent zero-degree equation: nonzero residual with no source blocks');
      }
      return;
    }
    this.addEquation(unresolved, value);
  }

  private addEquation(indices: number[], value: Uint8Array): void {
    if (this.equations.size >= MAX_PENDING_FRAMES) {
      throw new Error(`pending frame limit of ${MAX_PENDING_FRAMES} exceeded`);
    }
    const equation: Equation = { indices, value, active: true, queued: false };
    this.equations.add(equation);
    for (const index of indices) this.adjacency[index].add(equation);
    this.queueEquation(equation);
  }

  private queueEquation(equation: Equation): void {
    if (!equation.active || equation.queued) return;
    equation.queued = true;
    this.peelQueue.push(equation);
  }

  private removeEquation(equation: Equation): void {
    if (!equation.active) return;
    equation.active = false;
    this.equations.delete(equation);
    for (const index of equation.indices) this.adjacency[index]?.delete(equation);
  }

  private removeIndex(equation: Equation, index: number): void {
    let low = 0;
    let high = equation.indices.length - 1;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const value = equation.indices[middle];
      if (value === index) { equation.indices.splice(middle, 1); return; }
      if (value < index) low = middle + 1;
      else high = middle - 1;
    }
  }

  private markSource(index: number, block: Uint8Array): void {
    if (this.known[index]) return;
    this.blocks[index] = block;
    this.known[index] = true;
    this.received++;
    const affected = this.adjacency[index];
    if (!affected) return;
    for (const equation of affected) {
      if (!equation.active) continue;
      xorInto(equation.value, block);
      this.removeIndex(equation, index);
      affected.delete(equation);
      this.queueEquation(equation);
    }
  }

  private drainPeel(): void {
    let cursor = 0;
    while (cursor < this.peelQueue.length) {
      const equation = this.peelQueue[cursor++];
      equation.queued = false;
      if (!equation.active) continue;
      if (equation.indices.length === 0) {
        this.removeEquation(equation);
        if (!isZero(equation.value)) {
          this.noteError('inconsistent zero-degree equation: nonzero residual with no source blocks');
        }
        continue;
      }
      if (equation.indices.length !== 1) continue;
      const index = equation.indices[0];
      this.removeEquation(equation);
      if (!this.known[index]) {
        this.markSource(index, equation.value);
      } else {
        xorInto(equation.value, this.blocks[index]!);
        if (!isZero(equation.value)) {
          this.noteError('inconsistent zero-degree equation: nonzero residual with no source blocks');
        }
      }
    }
    this.peelQueue.length = 0;
  }

  private reduceCycles() {
    if (!this.metadata || !this.equations.size || this.equations.size > 64) return;
    const unknown = new Set<number>();
    for (const equation of this.equations) {
      for (const index of equation.indices) unknown.add(index);
    }
    if (!unknown.size || unknown.size > 64) return;
    const first = this.equations.values().next().value as Equation;
    if (Array.from(this.equations).every((equation) =>
      equation.indices.length === first.indices.length &&
      equation.indices.every((index, offset) => index === first.indices[offset])
    )) return;
    const basis = new Map<number, { indices: Set<number>; value: Uint8Array }>();
    let operations = 0;
    let inconsistent = false;
    for (const equation of this.equations) {
      const row = { indices: new Set(equation.indices), value: equation.value.slice() };
      while (row.indices.size) {
        let column = Infinity;
        for (const index of row.indices) column = Math.min(column, index);
        const pivot = basis.get(column);
        if (!pivot) {
          basis.set(column, row);
          break;
        }
        if (++operations > 4096) return;
        for (const index of pivot.indices) {
          if (row.indices.has(index)) row.indices.delete(index);
          else row.indices.add(index);
        }
        xorInto(row.value, pivot.value);
      }
      if (!row.indices.size && !isZero(row.value)) inconsistent = true;
    }
    if (inconsistent) this.noteError('inconsistent zero-degree equation: nonzero residual with no source blocks');
    for (const equation of [...this.equations]) this.removeEquation(equation);
    const solved: Array<{ index: number; value: Uint8Array }> = [];
    const unresolved: Array<{ indices: number[]; value: Uint8Array }> = [];
    for (const [index, row] of [...basis].sort((a, b) => b[0] - a[0])) {
      const ready = [...row.indices].every((other) => other === index || !!this.blocks[other]);
      if (!ready) {
        unresolved.push({ indices: [...row.indices].sort((a, b) => a - b), value: row.value });
        continue;
      }
      for (const other of row.indices) {
        if (other !== index) xorInto(row.value, this.blocks[other]!);
      }
      solved.push({ index, value: row.value });
    }
    for (const row of unresolved) this.addEquation(row.indices, row.value);
    for (const { index, value } of solved) this.markSource(index, value);
    this.drainPeel();
  }

  private noteError(message: string): void {
    this.operationError ??= message;
  }

  private acceptedResult(): FountainAddResult {
    const complete = !!this.metadata && this.received === this.metadata.chunks;
    const state = complete ? 'complete' : 'data';
    return this.operationError ? { state, error: this.operationError } : { state };
  }

  private async verifyAndCache(): Promise<Uint8Array | null> {
    const metadata = this.metadata!;
    const output = new Uint8Array(metadata.size);
    for (let i = 0; i < metadata.chunks; i++) {
      const block = this.blocks[i]!;
      const offset = i * metadata.chunkSize;
      output.set(block.subarray(0, Math.min(metadata.chunkSize, metadata.size - offset)), offset);
    }
    if (await sha256Hex(output) !== metadata.sha256) {
      this.checksumFailed = true;
      return null;
    }
    this.cached = output;
    return output;
  }
}
