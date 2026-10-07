import { useQuery } from '@tanstack/react-query';
import { SCENE_QUERY_KEY, useSceneStore } from '../store/scene';
import { api, unwrap } from './client';
import type { SceneDTO } from './sceneTypes';

// Mock mode (`npm run dev:mock`): keep the `import.meta.env.MODE === 'mock'` check inline
// at every dynamic import of src/mock — only then is the mock dropped from prod bundles.
async function fetchScene(): Promise<SceneDTO> {
  if (import.meta.env.MODE === 'mock') {
    const { getFixtureWorld } = await import('../mock/fixtureScene');
    return getFixtureWorld().scene;
  }
  // openapi-fetch widens [x, y] tuples to number[]; the schema itself has tuples.
  return unwrap(api.GET('/api/scene')) as Promise<SceneDTO>;
}

/** Loads the scene once and mirrors it into `useSceneStore` (indexes for the 3D scene). */
export function useSceneQuery() {
  return useQuery({
    queryKey: SCENE_QUERY_KEY,
    queryFn: async () => {
      const dto = await fetchScene();
      useSceneStore.getState().setScene(dto);
      return dto;
    },
    staleTime: Infinity,
  });
}
