import { useQuery } from '@tanstack/react-query';
import { SCENE_QUERY_KEY, useSceneStore } from '../store/scene';
import type { SceneDTO } from './sceneTypes';

// Mock mode (`npm run dev:mock`): keep the `import.meta.env.MODE === 'mock'` check inline
// at every dynamic import of src/mock — only then is the mock dropped from prod bundles.
async function fetchScene(): Promise<SceneDTO> {
  if (import.meta.env.MODE === 'mock') {
    const { getFixtureWorld } = await import('../mock/fixtureScene');
    return getFixtureWorld().scene;
  }
  // TODO(A-10): switch to the openapi-fetch client with auth.
  const res = await fetch('/api/scene');
  if (!res.ok) throw new Error(`GET /api/scene: ${res.status}`);
  return (await res.json()) as SceneDTO;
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
