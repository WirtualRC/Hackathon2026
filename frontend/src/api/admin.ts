import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ENTITY_BY_KEY, type EntityKey, type Row } from '../pages/admin/entities';
import { request } from './client';

export const adminKey = (entity: EntityKey) => ['admin', entity] as const;

/** All rows of a reference entity (a few hundred at most: no pagination). */
export function useEntityList(entity: EntityKey, enabled = true) {
  return useQuery({
    queryKey: adminKey(entity),
    queryFn: () => request<Row[]>('GET', ENTITY_BY_KEY.get(entity)!.endpoint),
    enabled,
    staleTime: 30_000,
  });
}

interface SaveArgs {
  id?: number;
  body: Record<string, unknown>;
}

export function useSaveEntity(entity: EntityKey) {
  const client = useQueryClient();
  const endpoint = ENTITY_BY_KEY.get(entity)!.endpoint;
  return useMutation({
    mutationFn: ({ id, body }: SaveArgs) =>
      id === undefined
        ? request<Row>('POST', endpoint, body)
        : request<Row>('PATCH', `${endpoint}/${id}`, body),
    onSuccess: () => client.invalidateQueries({ queryKey: adminKey(entity) }),
  });
}

export function useDeleteEntity(entity: EntityKey) {
  const client = useQueryClient();
  const endpoint = ENTITY_BY_KEY.get(entity)!.endpoint;
  return useMutation({
    mutationFn: (id: number) => request<void>('DELETE', `${endpoint}/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: adminKey(entity) }),
  });
}
