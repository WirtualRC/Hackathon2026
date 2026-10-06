import { createTheme } from '@mantine/core';

export const theme = createTheme({
  primaryColor: 'cyan',
  fontFamily: 'Inter Variable, sans-serif',
  headings: { fontFamily: 'Inter Variable, sans-serif' },
  defaultRadius: 'md',
});

/** Scene palette shared by the 3D scene and widgets. */
export const sceneColors = {
  background: '#0b0e14',
  ground: '#10151c',
  territory: '#1c2430',
  grid: '#3a4658',
  fog: '#0b0e14',
} as const;

/** Default site size until the scene is loaded (PLAN.md §3.1). */
export const DEFAULT_SITE = { name: '', width: 600, height: 400 } as const;
