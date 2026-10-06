import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useUiStore } from '../store/ui';

/**
 * Bloom with a high threshold: only emissive/HDR elements glow (alarm halos and rings,
 * vehicle beacons, lit windows and street lamps). Disabled by the performance monitor.
 */
export function Effects() {
  const enabled = useUiStore((s) => s.effectsEnabled);
  if (!enabled) return null;
  return (
    <EffectComposer multisampling={4}>
      <Bloom mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.15} intensity={0.9} />
      <Vignette offset={0.3} darkness={0.55} />
    </EffectComposer>
  );
}
