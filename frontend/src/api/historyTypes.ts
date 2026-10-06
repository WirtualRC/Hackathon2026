// TEMP: hand-written mirror of GET /api/history/frames (tasks/A-backend.md, A-09) until
// the endpoint exists. Replace with aliases from generated.ts after `npm run gen:api`.
import type {
  AccessMessage,
  CheckpointMessage,
  IncidentDTO,
  IncidentMessage,
  SensorState,
  TickMessage,
} from './wsTypes';

export interface HistoryInitial {
  /** All sensors: last value before `from`. */
  sensors: SensorState[];
  presence: Record<string, number[]>;
  /** Incidents open at `from`. */
  incidents: IncidentDTO[];
}

export type HistoryEvent = AccessMessage | CheckpointMessage | IncidentMessage;

export interface HistoryChunk {
  from: number;
  to: number;
  step: number;
  initial: HistoryInitial;
  /** Same shape as live ticks: all vehicles, changed sensors only. */
  frames: TickMessage[];
  /** Ascending by time. */
  events: HistoryEvent[];
}
