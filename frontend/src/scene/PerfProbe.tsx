import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { perf } from './perfStats';

/**
 * Measures FPS and draw calls per frame. `gl.info` is reset manually at the start of each
 * frame so shadow and post-processing passes are counted too.
 */
export function PerfProbe() {
  const get = useThree((s) => s.get);
  const frames = useRef(0);
  const since = useRef(0);

  // Restore automatic resets when the probe goes away.
  useEffect(
    () => () => {
      get().gl.info.autoReset = true;
    },
    [get],
  );

  // Priority -2: runs first in the frame — read last frame's totals, then reset.
  useFrame(({ gl }) => {
    const now = performance.now();
    if (gl.info.autoReset) {
      gl.info.autoReset = false;
      since.current = now;
    }
    perf.calls = gl.info.render.calls;
    perf.triangles = gl.info.render.triangles;
    gl.info.reset();
    frames.current++;
    if (now - since.current >= 500) {
      perf.fps = (frames.current * 1000) / (now - since.current);
      frames.current = 0;
      since.current = now;
    }
  }, -2);

  return null;
}
