import { Deflate, Inflate, strToU8 } from 'fflate';
import { uuid } from './geo';
import { abortTransactionOnSignal, db, TRIP_SCHEMA_VERSION } from './store';

export const TRIP_TRANSFER_VERSION = 1;
export const TRIP_TRANSFER_MAX_COMPRESSED_BYTES = 2 * 1024 * 1024;
export const TRIP_TRANSFER_MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_TRIPS = 100;
const MAX_SEGMENTS = 2_000;
const MAX_CHUNKS = 20_000;
const MAX_POINTS = 250_000;
const MAX_WAYPOINTS = 20_000;
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export type TripTransferErrorCode =
  | 'trip-transfer-empty'
  | 'trip-transfer-too-many-trips'
  | 'trip-transfer-too-large'
  | 'trip-transfer-invalid'
  | 'trip-transfer-aborted';

export class TripTransferError extends Error {
  code: TripTransferErrorCode;
  constructor(code: TripTransferErrorCode, message = code) {
    super(message);
    this.name = 'TripTransferError';
    this.code = code;
  }
}

export interface TripTransferPackage {
  v: number;
  kind: 'roametch-trip-transfer';
  createdAt: number;
  sender?: string;
  trips: any[];
  segments: any[];
  chunks: any[];
  waypoints: any[];
}

export interface TripTransferReadTarget {
  trips: any;
  segments: any;
  trackChunks: any;
  waypoints: any;
  transaction: any;
}

export interface TripTransferWriteTarget extends TripTransferReadTarget {
  transaction: any;
}

export interface BuildTripTransferOptions {
  target?: TripTransferReadTarget;
  sender?: string;
  signal?: AbortSignal;
  onProgress?: (progress: { phase: 'read' | 'compress'; loaded: number; total: number }) => void;
}

export interface BuiltTripTransfer {
  data: Uint8Array;
  pkg: TripTransferPackage;
  stats: { trips: number; points: number; waypoints: number; rawBytes: number; compressedBytes: number };
}

export interface ImportTripTransferOptions {
  target?: TripTransferWriteTarget;
  signal?: AbortSignal;
  conflict?: 'skip' | 'copy';
  selectedIds?: string[];
  copySuffix?: string;
}

export interface ImportTripTransferResult {
  imported: string[];
  skipped: string[];
  copied: string[];
  sourceIds: string[];
}

function abortError(signal?: AbortSignal) {
  if (signal?.reason instanceof Error) return signal.reason;
  if (typeof DOMException !== 'undefined') return new DOMException('The operation was aborted.', 'AbortError');
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError(signal);
}

function invalid(): never {
  throw new TripTransferError('trip-transfer-invalid');
}

function checkId(value: unknown): string {
  if (typeof value !== 'string' || !SAFE_ID.test(value)) invalid();
  return value;
}

function checkText(value: unknown, max: number, fallback = ''): string {
  if (value == null) return fallback;
  if (typeof value !== 'string' || value.length > max) invalid();
  return value;
}

function checkFinite(value: unknown, fallback = 0): number {
  if (value == null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid();
  return value;
}

function requireFinite(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid();
  return value;
}

function checkPoint(point: any) {
  if (!point || typeof point !== 'object' || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)
    || Math.abs(point.lat) > 90 || Math.abs(point.lon) > 180) invalid();
  if (point.t != null && !Number.isFinite(point.t)) invalid();
  if (point.alt != null && !Number.isFinite(point.alt)) invalid();
}

function mediaFreeWaypoint(waypoint: any) {
  const { mediaIds: _mediaIds, media: _media, photos: _photos, ...row } = waypoint;
  return {
    ...row,
    ...(row.type === 'photo' ? { type: 'custom', mediaIds: [] } : { mediaIds: [] })
  };
}

function validatePackage(value: any): TripTransferPackage {
  if (!value || typeof value !== 'object' || value.v !== TRIP_TRANSFER_VERSION
    || value.kind !== 'roametch-trip-transfer' || !Number.isFinite(value.createdAt)
    || !Array.isArray(value.trips) || !Array.isArray(value.segments)
    || !Array.isArray(value.chunks) || !Array.isArray(value.waypoints)) invalid();
  if (value.trips.length > MAX_TRIPS || value.segments.length > MAX_SEGMENTS
    || value.chunks.length > MAX_CHUNKS || value.waypoints.length > MAX_WAYPOINTS) {
    throw new TripTransferError('trip-transfer-too-large');
  }
  if (value.sender != null && (typeof value.sender !== 'string' || value.sender.length > 80)) invalid();

  const tripIds = new Set<string>();
  for (const trip of value.trips) {
    if (!trip || typeof trip !== 'object') invalid();
    const id = checkId(trip.id);
    if (tripIds.has(id)) invalid();
    if (!['recording', 'paused', 'finished'].includes(trip.status)) invalid();
    checkText(trip.name, 500);
    requireFinite(trip.createdAt);
    requireFinite(trip.updatedAt);
    if (trip.activity != null) checkText(trip.activity, 40);
    if (trip.schemaVersion != null && trip.schemaVersion !== TRIP_SCHEMA_VERSION) invalid();
    if (trip.reportedDistance != null) checkFinite(trip.reportedDistance);
    if (trip.tags != null && (!Array.isArray(trip.tags) || trip.tags.length > 50
      || trip.tags.some((tag: any) => typeof tag !== 'string' || tag.length > 80))) invalid();
    tripIds.add(id);
  }

  const segmentIds = new Set<string>();
  const segmentTrips = new Map<string, string>();
  const segmentIndexes = new Map<string, number>();
  for (const segment of value.segments) {
    if (!segment || typeof segment !== 'object') invalid();
    const id = checkId(segment.id);
    const tripId = checkId(segment.tripId);
    if (segmentIds.has(id) || !tripIds.has(tripId) || !Number.isInteger(segment.index) || segment.index < 0) invalid();
    requireFinite(segment.startTime);
    if (segment.endTime != null) checkFinite(segment.endTime);
    segmentIds.add(id);
    segmentTrips.set(id, tripId);
    segmentIndexes.set(id, segment.index);
  }
  const segmentIndexOwner = new Map<string, number>();
  for (const [segmentId, index] of segmentIndexes) {
    const key = `${segmentTrips.get(segmentId)}:${index}`;
    if (segmentIndexOwner.has(key)) invalid();
    segmentIndexOwner.set(key, index);
  }

  const chunkIds = new Set<string>();
  const chunkSequences = new Set<string>();
  const sequencesBySegment = new Map<string, number[]>();
  let pointCount = 0;
  for (const chunk of value.chunks) {
    if (!chunk || typeof chunk !== 'object') invalid();
    const id = checkId(chunk.id);
    const tripId = checkId(chunk.tripId);
    const segmentId = checkId(chunk.segmentId);
    if (chunkIds.has(id) || segmentTrips.get(segmentId) !== tripId
      || !Number.isInteger(chunk.seq) || chunk.seq < 0 || !Array.isArray(chunk.points)) invalid();
    const sequenceKey = `${segmentId}:${chunk.seq}`;
    if (chunkSequences.has(sequenceKey)) invalid();
    chunkSequences.add(sequenceKey);
    chunkIds.add(id);
    if (!sequencesBySegment.has(segmentId)) sequencesBySegment.set(segmentId, []);
    sequencesBySegment.get(segmentId)!.push(chunk.seq);
    pointCount += chunk.points.length;
    if (pointCount > MAX_POINTS) throw new TripTransferError('trip-transfer-too-large');
    for (const point of chunk.points) checkPoint(point);
  }
  for (const sequences of sequencesBySegment.values()) {
    sequences.sort((a, b) => a - b);
    if (sequences.some((seq, index) => seq !== index)) invalid();
  }

  const waypointIds = new Set<string>();
  for (const waypoint of value.waypoints) {
    if (!waypoint || typeof waypoint !== 'object') invalid();
    const id = checkId(waypoint.id);
    if (waypointIds.has(id) || !tripIds.has(waypoint.tripId)) invalid();
    requireFinite(waypoint.lat);
    requireFinite(waypoint.lon);
    if (Math.abs(waypoint.lat) > 90 || Math.abs(waypoint.lon) > 180) invalid();
    checkText(waypoint.name, 500);
    checkText(waypoint.desc, 20_000);
    if (waypoint.time != null) checkFinite(waypoint.time);
    if (waypoint.mediaIds != null && (!Array.isArray(waypoint.mediaIds) || waypoint.mediaIds.length)) invalid();
    if (waypoint.media != null || waypoint.photos != null) invalid();
    waypointIds.add(id);
  }
  return value as TripTransferPackage;
}

function compressBytes(data: Uint8Array, signal?: AbortSignal) {
  return new Promise<Uint8Array>((resolve, reject) => {
    if (signal?.aborted) { reject(abortError(signal)); return; }
    const chunks: Uint8Array[] = [];
    let total = 0;
    let settled = false;
    let oversized = false;
    const finish = (error?: any) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      if (error) { reject(error); return; }
      const out = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
      resolve(out);
    };
    const onAbort = () => finish(abortError(signal));
    signal?.addEventListener('abort', onAbort, { once: true });
    const stream = new Deflate({ level: 6 }, (chunk, final) => {
      if (settled) return;
      total += chunk.byteLength;
      if (total > TRIP_TRANSFER_MAX_COMPRESSED_BYTES) {
        oversized = true;
        stream.ondata = () => {};
        finish(new TripTransferError('trip-transfer-too-large'));
        return;
      }
      if (chunk.byteLength) chunks.push(chunk);
      if (final) finish();
    });
    try {
      for (let offset = 0; offset < data.byteLength && !oversized; offset += 1024 * 1024) {
        stream.push(data.subarray(offset, offset + 1024 * 1024));
      }
      if (!oversized) stream.push(new Uint8Array(), true);
    } catch (error) {
      finish(error);
    }
  });
}

function decompressBytes(data: Uint8Array, signal?: AbortSignal) {
  return new Promise<Uint8Array>((resolve, reject) => {
    throwIfAborted(signal);
    const chunks: Uint8Array[] = [];
    let total = 0;
    let failed = false;
    const stream = new Inflate((chunk) => {
      if (failed) return;
      total += chunk.byteLength;
      if (total > TRIP_TRANSFER_MAX_JSON_BYTES) {
        failed = true;
        stream.ondata = () => {};
        reject(new TripTransferError('trip-transfer-too-large'));
        return;
      }
      if (chunk.byteLength) chunks.push(chunk);
    });
    try {
      for (let offset = 0; offset < data.byteLength && !failed; offset += 64 * 1024) {
        stream.push(data.subarray(offset, offset + 64 * 1024), offset + 64 * 1024 >= data.byteLength);
      }
    } catch {
      failed = true;
      reject(new TripTransferError('trip-transfer-invalid'));
    }
    if (failed) return;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
    resolve(out);
  });
}

export async function buildTripTransfer(ids: string[], options: BuildTripTransferOptions = {}): Promise<BuiltTripTransfer> {
  throwIfAborted(options.signal);
  const selected = [...new Set(ids)];
  if (!selected.length) throw new TripTransferError('trip-transfer-empty');
  if (selected.length > MAX_TRIPS) throw new TripTransferError('trip-transfer-too-many-trips');
  for (const id of selected) checkId(id);
  const target = options.target || db;
  const rows = await target.transaction('r', [target.trips, target.segments, target.trackChunks, target.waypoints], async () => {
    const trips = await target.trips.bulkGet(selected);
    const foundIds = trips.filter(Boolean).map((trip: any) => trip.id);
    const [segments, chunks, waypoints] = await Promise.all([
      target.segments.where('tripId').anyOf(foundIds).toArray(),
      target.trackChunks.where('tripId').anyOf(foundIds).toArray(),
      target.waypoints.where('tripId').anyOf(foundIds).toArray()
    ]);
    return {
      trips: trips.filter(Boolean),
      segments,
      chunks,
      waypoints: waypoints.map(mediaFreeWaypoint)
    };
  });
  throwIfAborted(options.signal);
  if (!rows.trips.length) throw new TripTransferError('trip-transfer-empty');
  const pkg: TripTransferPackage = {
    v: TRIP_TRANSFER_VERSION,
    kind: 'roametch-trip-transfer',
    createdAt: Date.now(),
    ...(options.sender ? { sender: options.sender.slice(0, 80) } : {}),
    trips: rows.trips.map((trip: any) => {
      const { statsCache: _statsCache, thumbPoints: _thumbPoints, ...row } = trip;
      return { ...row, statsCache: null, thumbPoints: null };
    }),
    segments: rows.segments,
    chunks: rows.chunks,
    waypoints: rows.waypoints
  };
  validatePackage(pkg);
  const raw = encoder.encode(JSON.stringify(pkg));
  if (raw.byteLength > TRIP_TRANSFER_MAX_JSON_BYTES) throw new TripTransferError('trip-transfer-too-large');
  options.onProgress?.({ phase: 'compress', loaded: 0, total: raw.byteLength });
  const data = await compressBytes(raw, options.signal);
  throwIfAborted(options.signal);
  options.onProgress?.({ phase: 'compress', loaded: raw.byteLength, total: raw.byteLength });
  return {
    data,
    pkg,
    stats: {
      trips: pkg.trips.length,
      points: pkg.chunks.reduce((sum, chunk) => sum + chunk.points.length, 0),
      waypoints: pkg.waypoints.length,
      rawBytes: raw.byteLength,
      compressedBytes: data.byteLength
    }
  };
}

export async function decodeTripTransfer(data: Uint8Array): Promise<TripTransferPackage> {
  if (!data.byteLength || data.byteLength > TRIP_TRANSFER_MAX_COMPRESSED_BYTES) {
    throw new TripTransferError(data.byteLength ? 'trip-transfer-too-large' : 'trip-transfer-invalid');
  }
  const raw = await decompressBytes(data);
  let parsed: any;
  try { parsed = JSON.parse(decoder.decode(raw)); } catch { invalid(); }
  return validatePackage(parsed);
}

export async function findTripTransferConflicts(pkg: TripTransferPackage, options: { target?: TripTransferReadTarget } = {}) {
  const target = options.target || db;
  const existing = await target.trips.bulkGet(pkg.trips.map((trip) => trip.id));
  return pkg.trips.filter((_trip, index) => existing[index]).map((trip) => trip.id);
}

export async function importTripTransfer(
  input: TripTransferPackage,
  options: ImportTripTransferOptions = {}
): Promise<ImportTripTransferResult> {
  throwIfAborted(options.signal);
  const pkg = validatePackage(input);
  const target = options.target || db;
  const requested = options.selectedIds === undefined ? null : new Set(options.selectedIds);
  const selectedTrips = pkg.trips.filter((trip) => !requested || requested.has(trip.id));
  if (!selectedTrips.length) throw new TripTransferError('trip-transfer-empty');
  const selectedIds = new Set(selectedTrips.map((trip) => trip.id));
  const segments = pkg.segments.filter((row) => selectedIds.has(row.tripId));
  const segmentIds = new Set(segments.map((row) => row.id));
  const chunks = pkg.chunks.filter((row) => segmentIds.has(row.segmentId));
  const waypoints = pkg.waypoints.filter((row) => selectedIds.has(row.tripId)).map(mediaFreeWaypoint);
  const conflict = options.conflict || 'skip';
  if (conflict !== 'skip' && conflict !== 'copy') throw new TripTransferError('trip-transfer-invalid');

  const result = await target.transaction('rw', [target.trips, target.segments, target.trackChunks, target.waypoints], async (transaction: any) => {
    const detachAbort = abortTransactionOnSignal(transaction, options.signal);
    try {
      const existingRows = await target.trips.bulkGet(selectedTrips.map((trip) => trip.id));
      const existing = new Set(existingRows.filter(Boolean).map((trip: any) => trip.id));
      const tripMap = new Map<string, string>();
      const segmentMap = new Map<string, string>();
      const skipped: string[] = [];
      const copied: string[] = [];
      const imported: string[] = [];
      for (const source of selectedTrips) {
        if (!existing.has(source.id)) {
          tripMap.set(source.id, source.id);
          imported.push(source.id);
          continue;
        }
        if (conflict === 'skip') {
          skipped.push(source.id);
          continue;
        }
        const nextId = uuid();
        tripMap.set(source.id, nextId);
        copied.push(source.id);
      }
      for (const source of segments) {
        const tripId = tripMap.get(source.tripId);
        if (!tripId) continue;
        const id = tripId === source.tripId ? source.id : uuid();
        segmentMap.set(source.id, id);
        await target.segments.add({ ...source, id, tripId });
      }
      for (const source of chunks) {
        const tripId = tripMap.get(source.tripId);
        const segmentId = segmentMap.get(source.segmentId);
        if (!tripId || !segmentId) continue;
        const id = tripId === source.tripId ? source.id : uuid();
        await target.trackChunks.add({ ...source, id, tripId, segmentId });
      }
      for (const source of waypoints) {
        const tripId = tripMap.get(source.tripId);
        if (!tripId) continue;
        const id = tripId === source.tripId ? source.id : uuid();
        await target.waypoints.add(mediaFreeWaypoint({ ...source, id, tripId }));
      }
      for (const source of selectedTrips) {
        const sourceId = source.id;
        const id = tripMap.get(sourceId);
        if (!id) continue;
        const suffix = id !== sourceId && options.copySuffix ? String(options.copySuffix).slice(0, 100) : '';
        await target.trips.add({
          ...source,
          id,
          name: `${checkText(source.name, 500)}${suffix}`.slice(0, 600),
          status: source.status === 'recording' ? 'paused' : source.status,
          schemaVersion: TRIP_SCHEMA_VERSION,
          statsCache: null,
          thumbPoints: null
        });
      }
      return {
        imported: imported.map((id) => tripMap.get(id)!),
        skipped,
        copied: copied.map((id) => tripMap.get(id)!),
        sourceIds: selectedTrips.map((trip) => trip.id)
      };
    } finally {
      detachAbort();
    }
  });
  return result;
}

export function tripTransferSummary(pkg: TripTransferPackage) {
  return {
    trips: pkg.trips.length,
    points: pkg.chunks.reduce((sum, chunk) => sum + chunk.points.length, 0),
    waypoints: pkg.waypoints.length
  };
}
