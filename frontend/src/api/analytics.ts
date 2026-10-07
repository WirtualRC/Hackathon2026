import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, unwrap } from './client';
import type { components } from './generated';

type Schemas = components['schemas'];
export type Summary = Schemas['SummaryDTO'];
export type BuildingSeries = Schemas['BuildingSeries'];
export type VehicleUsage = Schemas['VehicleUsage'];
export type EnergyStats = Schemas['EnergyDTO'];
export type IncidentStats = Schemas['IncidentStats'];
export type Bucket = '1m' | '5m' | '15m' | '1h';

/** Analytics window in sim time (ISO bounds, as the REST API expects). */
export interface AnalyticsRange {
  from: string;
  to: string;
  bucket: Bucket;
}

const REFRESH_MS = 30_000;

function useAnalytics<T>(
  name: string,
  range: AnalyticsRange | null,
  load: (r: AnalyticsRange) => Promise<T>,
) {
  return useQuery({
    queryKey: ['analytics', name, range],
    queryFn: () => load(range!),
    enabled: range !== null,
    // A new window every 30 s: keep showing the previous charts while it loads.
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
}

export const useSummary = (range: AnalyticsRange | null) =>
  useAnalytics('summary', range, (r) =>
    unwrap(api.GET('/api/analytics/summary', { params: { query: r } })),
  );

export const useVehicleUsage = (range: AnalyticsRange | null) =>
  useAnalytics('vehicles', range, ({ from, to }) =>
    unwrap(api.GET('/api/analytics/vehicles', { params: { query: { from, to } } })),
  );

export const useStorage = (range: AnalyticsRange | null) =>
  useAnalytics('storage', range, (r) =>
    unwrap(api.GET('/api/analytics/storage', { params: { query: r } })),
  );

export const useOccupancy = (range: AnalyticsRange | null) =>
  useAnalytics('occupancy', range, (r) =>
    unwrap(api.GET('/api/analytics/occupancy', { params: { query: r } })),
  );

export const useEnergy = (range: AnalyticsRange | null) =>
  useAnalytics('energy', range, (r) =>
    unwrap(api.GET('/api/analytics/energy', { params: { query: r } })),
  );

export const useIncidentStats = (range: AnalyticsRange | null) =>
  useAnalytics('incidents', range, ({ from, to }) =>
    unwrap(api.GET('/api/analytics/incidents', { params: { query: { from, to } } })),
  );
