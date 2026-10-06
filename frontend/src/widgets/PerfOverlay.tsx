import { useEffect, useRef } from 'react';
import { perf } from '../scene/perfStats';

/** FPS / draw calls / triangles readout (`?stats=1`), updated twice a second. */
export function PerfOverlay() {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = setInterval(() => {
      if (el.current) {
        el.current.textContent = `${perf.fps.toFixed(0)} FPS · ${perf.calls} draw calls · ${(
          perf.triangles / 1000
        ).toFixed(0)}k tris`;
      }
    }, 500);
    return () => clearInterval(id);
  }, []);
  return (
    <div
      ref={el}
      data-testid="perf-overlay"
      style={{
        position: 'absolute',
        left: 8,
        top: 8,
        padding: '2px 8px',
        font: '12px monospace',
        color: '#8ce99a',
        background: 'rgba(0,0,0,0.6)',
        borderRadius: 4,
        pointerEvents: 'none',
      }}
    />
  );
}
