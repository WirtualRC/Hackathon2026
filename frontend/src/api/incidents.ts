// REST incidents (B-12): aliases over generated.ts and the conversion to the WS shape.
// The UI works with IncidentDTO (epoch ms) everywhere, live and from REST alike.
import { api, unwrap } from './client';
import type { components } from './generated';
import type { IncidentDTO, IncidentStatus } from './wsTypes';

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
  type?: string[];
  severity?: string[];
  from?: number;
  to?: number;
  limit?: number;
}

/** GET /api/incidents — newest first. */
export async function fetchIncidents(filter: IncidentFilter = {}): Promise<IncidentDTO[]> {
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
  const row = await unwrap(
    api.POST('/api/incidents/{incident_id}/comments', {
      params: { path: { incident_id: id } },
      body: { text },
    }),
  );
  return incidentFromRest(row);
}
