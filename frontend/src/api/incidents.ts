// REST incidents (B-12): aliases over generated.ts and the conversion to the WS shape.
// The UI works with IncidentDTO (epoch ms) everywhere, live and from REST alike.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { filterIncidents } from '../store/incidents';
import { api, unwrap } from './client';
import type { components } from './generated';
import type { IncidentDTO, IncidentSeverity, IncidentStatus, IncidentType } from './wsTypes';

type Schemas = components['schemas'];
export type IncidentOut = Schemas['IncidentOut'];

const ms = (iso: string | null): number | null => (iso === null ? null : Date.parse(iso));

/** REST (ISO 8601) -> WS shape (epoch ms). */
export function incidentFromRest(r: IncidentOut): IncidentDTO {
  return {
    ...r,
    started_at: Date.parse(r.started_at),
    acknowledged_at: ms(r.acknowledged_at),
    resolved_at: ms(r.resolved_at),
    comments: r.comments.map((c) => ({ ...c, ts: Date.parse(c.ts) })),
  };
}

export interface IncidentFilter {
  status?: IncidentStatus[];
  type?: IncidentType[];
  severity?: IncidentSeverity[];
  from?: number;
  to?: number;
  limit?: number;
}

export const INCIDENTS_QUERY_KEY = ['incidents'] as const;

/** GET /api/incidents — newest first. */
export async function fetchIncidents(filter: IncidentFilter = {}): Promise<IncidentDTO[]> {
  if (import.meta.env.MODE === 'mock') {
    const { mockIncidentsInRange } = await import('../mock/mockHistory');
    const all = await mockIncidentsInRange(filter.from ?? 0, filter.to ?? Number.MAX_SAFE_INTEGER);
    const sorted = filterIncidents(all, filter).sort((a, b) => b.started_at - a.started_at);
    return sorted.slice(0, filter.limit ?? 200);
  }
  const iso = (t: number | undefined) => (t === undefined ? undefined : new Date(t).toISOString());
  const join = (v: string[] | undefined) => (v && v.length ? [v.join(',')] : undefined);
  const rows = await unwrap(
    api.GET('/api/incidents', {
      params: {
        query: {
          status: join(filter.status),
          type: join(filter.type),
          severity: join(filter.severity),
          from: iso(filter.from),
          to: iso(filter.to),
          limit: filter.limit,
        },
      },
    }),
  );
  return rows.map(incidentFromRest);
}

/** PATCH /api/incidents/{id}: status and / or assignee. */
export async function patchIncident(
  id: number,
  body: { status?: IncidentStatus; assignee_user_id?: number | null },
): Promise<IncidentDTO> {
  if (import.meta.env.MODE === 'mock') {
    const { getMockEngine } = await import('../mock/mockEngine');
    return getMockEngine().patchIncident(id, body);
  }
  const row = await unwrap(
    api.PATCH('/api/incidents/{incident_id}', { params: { path: { incident_id: id } }, body }),
  );
  return incidentFromRest(row);
}

/** POST /api/incidents/{id}/comments. */
export async function addIncidentComment(id: number, text: string): Promise<IncidentDTO> {
  if (import.meta.env.MODE === 'mock') {
    const { getMockEngine } = await import('../mock/mockEngine');
    return getMockEngine().commentIncident(id, text);
  }
  const row = await unwrap(
    api.POST('/api/incidents/{incident_id}/comments', {
      params: { path: { incident_id: id } },
      body: { text },
    }),
  );
  return incidentFromRest(row);
}

/** The incident list for the incidents page; refreshed on WS incident events (see page). */
export function useIncidents(filter: IncidentFilter) {
  return useQuery({
    queryKey: [...INCIDENTS_QUERY_KEY, filter],
    queryFn: () => fetchIncidents(filter),
    placeholderData: keepPreviousData,
  });
}
