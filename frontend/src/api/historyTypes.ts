// GET /api/history/frames types: aliases over generated.ts (`npm run gen:api`).
import type { components } from './generated';
import type { AccessMessage, CheckpointMessage, IncidentMessage } from './wsTypes';

type Schemas = components['schemas'];

export type HistoryInitial = Schemas['HistoryInitial'];

/** Same message shapes as the live stream (wsTypes.ts). */
export type HistoryEvent = AccessMessage | CheckpointMessage | IncidentMessage;

export type HistoryChunk = Schemas['HistoryChunk'];
