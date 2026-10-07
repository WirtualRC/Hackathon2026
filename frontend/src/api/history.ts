import { api, unwrap } from './client';
import { fetchIncidents } from './incidents';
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
  return unwrap(
    api.GET('/api/history/frames', { params: { query: { from, to, step } } }),
  ) as Promise<HistoryChunk>;
}

/** Incidents started in [from, to) for timeline marks (GET /api/incidents). */
export async function fetchIncidentsInRange(from: number, to: number): Promise<IncidentDTO[]> {
  if (import.meta.env.MODE === 'mock') {
    const { mockIncidentsInRange } = await import('../mock/mockHistory');
    return mockIncidentsInRange(from, to);
  }
  return fetchIncidents({ from, to, limit: 1000 });
}
