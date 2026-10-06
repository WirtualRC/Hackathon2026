import type { HistoryChunk } from './historyTypes';
import type { IncidentDTO } from './wsTypes';

// Mock mode: keep the `import.meta.env.MODE === 'mock'` check inline at each dynamic
// import of src/mock so production builds drop the mock.

/** GET /api/history/frames — one chunk of history (≤ 15 min). */
export async function fetchHistoryChunk(
  from: number,
  to: number,
  step = 1000,
): Promise<HistoryChunk> {
  if (import.meta.env.MODE === 'mock') {
    const { mockHistoryChunk } = await import('../mock/mockHistory');
    return mockHistoryChunk(from, to, step);
  }
  // TODO(A-10): switch to the openapi-fetch client with auth.
  const res = await fetch(`/api/history/frames?from=${from}&to=${to}&step=${step}`);
  if (!res.ok) throw new Error(`GET /api/history/frames: ${res.status}`);
  return (await res.json()) as HistoryChunk;
}

const toMs = (v: unknown): number | null =>
  typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : null;

/** Incidents started in [from, to] for timeline marks (GET /api/incidents, B-12). */
export async function fetchIncidentsInRange(from: number, to: number): Promise<IncidentDTO[]> {
  if (import.meta.env.MODE === 'mock') {
    const { mockIncidentsInRange } = await import('../mock/mockHistory');
    return mockIncidentsInRange(from, to);
  }
  const qs = new URLSearchParams({
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
  });
  const res = await fetch(`/api/incidents?${qs}`);
  if (!res.ok) throw new Error(`GET /api/incidents: ${res.status}`);
  // REST timestamps are ISO 8601; the UI works in epoch ms like the WS contract.
  const raw = (await res.json()) as Record<string, unknown>[];
  return raw.map((r) => ({
    ...(r as unknown as IncidentDTO),
    started_at: toMs(r.started_at) ?? 0,
    acknowledged_at: toMs(r.acknowledged_at),
    resolved_at: toMs(r.resolved_at),
  }));
}
