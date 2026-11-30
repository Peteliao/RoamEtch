import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildTripTransfer, decodeTripTransfer, findTripTransferConflicts, importTripTransfer,
  TRIP_TRANSFER_MAX_COMPRESSED_BYTES, TripTransferError
} from '../src/core/tripTransfer';
import { createFountainEncoder, FountainDecoder } from '../src/core/fountain';
import { createTrip, db, loadTripFull } from '../src/core/store';

async function seedTrip(name = 'Alpine loop') {
  const trip = await createTrip({ name, activity: 'hike', status: 'finished', hasTime: true });
  const segment = await db.segments.add({ id: `seg-${trip.id}`, tripId: trip.id, index: 0, startTime: 10, endTime: 20 });
  await db.trackChunks.add({
    id: `chunk-${trip.id}`, tripId: trip.id, segmentId: segment, seq: 0,
    points: [{ lat: 30, lon: 120, t: 10, alt: 5 }, { lat: 30.01, lon: 120.01, t: 20, alt: 8 }]
  });
  await db.waypoints.add({
    id: `wp-${trip.id}`, tripId: trip.id, lat: 30.005, lon: 120.005, time: 15,
    type: 'view', name: 'Lookout', desc: 'A good view', mediaIds: []
  });
  await db.waypoints.add({
    id: `photo-${trip.id}`, tripId: trip.id, lat: 30.006, lon: 120.006, time: 16,
    type: 'photo', name: 'Photo spot', mediaIds: ['media-1']
  });
  await db.media.add({
    id: 'media-1', tripId: trip.id, blob: new Blob(['secret']), thumb: new Blob(['thumb']),
    width: 10, height: 10, createdAt: 16
  });
  await db.trips.update(trip.id, { statsCache: { distance: 999 }, thumbPoints: [{ lat: 1, lon: 2 }] });
  return trip;
}

beforeEach(async () => {
  await Promise.all(['trips', 'segments', 'trackChunks', 'trackSnapshots', 'waypoints', 'media'].map((table) => db[table].clear()));
});

describe('trip transfer package', () => {
  it('round-trips tracks and metadata without media', async () => {
    const trip = await seedTrip();
    const built = await buildTripTransfer([trip.id], { sender: 'Phone A' });
    expect(built.stats.trips).toBe(1);
    expect(built.stats.points).toBe(2);
    expect(built.stats.waypoints).toBe(2);
    expect(JSON.stringify(built.pkg)).not.toContain('secret');
    expect(built.pkg.trips[0].statsCache).toBeNull();
    expect(built.pkg.trips[0].thumbPoints).toBeNull();
    expect(built.pkg.waypoints.find((row) => row.id === `photo-${trip.id}`)).toMatchObject({ type: 'custom', mediaIds: [] });

    const decoded = await decodeTripTransfer(built.data);
    expect(decoded).toEqual(built.pkg);
    await Promise.all(['trips', 'segments', 'trackChunks', 'waypoints', 'media'].map((table) => db[table].clear()));
    const result = await importTripTransfer(decoded);
    expect(result.imported).toEqual([trip.id]);
    expect(await db.media.where('tripId').equals(trip.id).count()).toBe(0);
    const full = await loadTripFull(trip.id);
    expect(full.trip.name).toBe('Alpine loop');
    expect(full.segments[0].points).toHaveLength(2);
    expect(full.waypoints).toHaveLength(2);
    expect(full.waypoints.every((waypoint) => waypoint.mediaIds.length === 0)).toBe(true);
  });

  it('skips existing trip IDs by default and can import a remapped copy', async () => {
    const source = await seedTrip();
    const built = await buildTripTransfer([source.id]);
    await db.trips.update(source.id, { name: 'Receiver copy', statsCache: { distance: 123 } });
    expect(await findTripTransferConflicts(built.pkg)).toEqual([source.id]);

    const skipped = await importTripTransfer(built.pkg);
    expect(skipped.skipped).toEqual([source.id]);
    expect((await db.trips.get(source.id)).name).toBe('Receiver copy');

    const copied = await importTripTransfer(built.pkg, { conflict: 'copy', copySuffix: ' (copy)' });
    expect(copied.copied).toHaveLength(1);
    const newId = copied.copied[0];
    expect(newId).not.toBe(source.id);
    expect((await db.trips.get(newId)).name).toBe('Alpine loop (copy)');
    expect((await db.trips.get(source.id)).name).toBe('Receiver copy');
    expect(await db.trackChunks.where('tripId').equals(newId).count()).toBe(1);
    expect(await db.waypoints.where('tripId').equals(newId).count()).toBe(2);
  });

  it('rejects malformed and oversized transfer data', async () => {
    await expect(buildTripTransfer([])).rejects.toMatchObject({ code: 'trip-transfer-empty' });
    await expect(decodeTripTransfer(new Uint8Array([1, 2, 3]))).rejects.toBeInstanceOf(TripTransferError);
    await expect(decodeTripTransfer(new Uint8Array(TRIP_TRANSFER_MAX_COMPRESSED_BYTES + 1))).rejects.toMatchObject({ code: 'trip-transfer-too-large' });
    const built = await buildTripTransfer([(await seedTrip()).id]);
    const malformed = structuredClone(built.pkg);
    malformed.chunks[0].points[0].lat = 999;
    await expect(importTripTransfer(malformed)).rejects.toMatchObject({ code: 'trip-transfer-invalid' });
    await expect(importTripTransfer(built.pkg, { selectedIds: [] })).rejects.toMatchObject({ code: 'trip-transfer-empty' });
    await expect(importTripTransfer(built.pkg, { conflict: 'replace' as 'skip' })).rejects.toMatchObject({ code: 'trip-transfer-invalid' });

    const missingDate = structuredClone(built.pkg);
    delete missingDate.trips[0].createdAt;
    await expect(importTripTransfer(missingDate)).rejects.toMatchObject({ code: 'trip-transfer-invalid' });
    const missingLocation = structuredClone(built.pkg);
    delete missingLocation.waypoints[0].lat;
    await expect(importTripTransfer(missingLocation)).rejects.toMatchObject({ code: 'trip-transfer-invalid' });
    const embeddedMedia = structuredClone(built.pkg);
    embeddedMedia.waypoints[0].media = { blob: 'secret' };
    await expect(importTripTransfer(embeddedMedia)).rejects.toMatchObject({ code: 'trip-transfer-invalid' });
  });

  it('round-trips a package through dropped, reversed fountain frames into IndexedDB', async () => {
    const trip = await seedTrip();
    const built = await buildTripTransfer([trip.id], { sender: 'Fountain test' });
    const encoder = await createFountainEncoder(built.data, { chunkSize: 32, sender: 'Fountain test' });
    const frames = Array.from({ length: 240 }, (_, index) => encoder.frameAt(index));
    const decoder = new FountainDecoder();
    for (const frame of frames.filter((_, index) => index % 3 !== 1).reverse()) {
      expect(decoder.addFrame(frame).state).not.toBe('ignored');
    }
    expect(decoder.progress.complete).toBe(true);
    const recovered = await decoder.tryFinish();
    expect(recovered).toEqual(built.data);
    const pkg = await decodeTripTransfer(recovered!);
    expect(pkg).toEqual(built.pkg);

    await Promise.all(['trips', 'segments', 'trackChunks', 'trackSnapshots', 'waypoints', 'media'].map((table) => db[table].clear()));
    const result = await importTripTransfer(pkg);
    expect(result.imported).toEqual([trip.id]);
    expect(await db.media.where('tripId').equals(trip.id).count()).toBe(0);
    const full = await loadTripFull(trip.id);
    expect(full.trip.name).toBe('Alpine loop');
    expect(full.segments[0].points).toHaveLength(2);
    expect(full.waypoints).toHaveLength(2);
    expect(full.waypoints.every((waypoint) => waypoint.mediaIds.length === 0)).toBe(true);
  });
});
