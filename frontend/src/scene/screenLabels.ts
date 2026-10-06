import { useFrame } from '@react-three/fiber';
import { useCallback, useRef } from 'react';
import { Vector3 } from 'three';

// DOM labels over the canvas without drei <Html>: that one creates a React root per
// label and races under StrictMode. Labels here are plain elements of the main React
// tree; `LabelProjector` (inside the Canvas) moves them every frame.

/** 'center' centres the element on the point; 'above' puts its bottom edge above the point. */
export type AnchorAlign = 'center' | 'above';

interface Anchor {
  el: HTMLElement;
  pos: Vector3;
  hidden: boolean;
  align: AnchorAlign;
}

const ALIGN_TRANSFORM: Record<AnchorAlign, string> = {
  center: 'translate(-50%, -50%)',
  above: 'translate(-50%, calc(-100% - 22px))',
};

const anchors = new Set<Anchor>();

/**
 * Ref callback for a label element anchored at a three.js world position.
 * Update `pos`/`hidden` through the returned handle without re-rendering.
 */
export function useScreenAnchor(
  x: number,
  y: number,
  z: number,
  hidden = false,
  align: AnchorAlign = 'center',
) {
  const anchor = useRef<Anchor | null>(null);
  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      const a: Anchor = { el, pos: new Vector3(x, y, z), hidden, align };
      el.style.position = 'absolute';
      el.style.left = '0';
      el.style.top = '0';
      el.style.visibility = 'hidden';
      anchors.add(a);
      anchor.current = a;
      return () => {
        anchors.delete(a);
        anchor.current = null;
      };
    },
    [x, y, z, hidden, align],
  );
  return { ref, anchor };
}

const v = new Vector3();

/** Projects all registered labels; mount once inside the Canvas. */
export function LabelProjector() {
  useFrame(({ camera, size }) => {
    for (const a of anchors) {
      if (a.hidden) {
        a.el.style.visibility = 'hidden';
        continue;
      }
      v.copy(a.pos).project(camera);
      if (v.z > 1 || v.z < -1) {
        a.el.style.visibility = 'hidden';
        continue;
      }
      const sx = ((v.x + 1) / 2) * size.width;
      const sy = ((1 - v.y) / 2) * size.height;
      a.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) ${ALIGN_TRANSFORM[a.align]}`;
      a.el.style.visibility = 'visible';
      // Nearer labels on top.
      a.el.style.zIndex = String(Math.round((1 - v.z) * 100000));
    }
  });
  return null;
}
