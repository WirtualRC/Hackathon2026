// Demo controls (B-15, admin only): scenarios and simulation speed.
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from './client';
import type { components } from './generated';

type Schemas = components['schemas'];
export type ScenarioInfo = Schemas['ScenarioInfo'];
export type SimSpeed = Schemas['SimSpeedIn']['speed'];

export const SIM_SPEEDS: SimSpeed[] = [1, 5, 10, 30];

/** Scenario list with `running` flags; polled while the panel is open. */
export function useScenarios(enabled: boolean) {
  return useQuery({
    queryKey: ['demo', 'scenarios'],
    queryFn: () => unwrap(api.GET('/api/demo/scenarios')),
    enabled: enabled && import.meta.env.MODE !== 'mock',
    refetchInterval: 3000,
  });
}

export const runScenario = (name: string) =>
  unwrap(api.POST('/api/demo/scenarios/{name}/run', { params: { path: { name } } }));

export const stopScenarios = () => unwrap(api.POST('/api/demo/stop'));

export const setSimSpeed = (speed: SimSpeed) =>
  unwrap(api.POST('/api/demo/sim', { body: { speed } }));
