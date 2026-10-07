import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * DOM elements pinned to points of the 3D scene (chips, cards, labels). Positions are
 * projected every frame and written straight to `style`, bypassing React.
 */
export interface AnchorSpec {
  world: () => THREE.Vector3 | null;
  opacity: () => number;
}

const anchors = new Map<HTMLElement, AnchorSpec>();

/** Stable ref callback for an anchored element; define specs at module level. */
export function anchorRef(spec: AnchorSpec): (el: HTMLElement | null) => (() => void) | undefined {
  return (el) => {
    if (!el) return undefined;
    anchors.set(el, spec);
    el.style.opacity = '0';
    el.style.visibility = 'hidden';
    return () => {
      anchors.delete(el);
    };
  };
}

const v = new THREE.Vector3();

const frameHooks = new Set<() => void>();

/** Runs `fn` on every rendered frame (DOM read-outs tied to the model clock). */
export function onFrame(fn: () => void): () => void {
  frameHooks.add(fn);
  return () => {
    frameHooks.delete(fn);
  };
}

export function AnchorUpdater() {
  const size = useThree((s) => s.size);
  useFrame(({ camera }) => {
    for (const fn of frameHooks) fn();
    for (const [el, spec] of anchors) {
      const world = spec.world();
      let opacity = world ? spec.opacity() : 0;
      if (world && opacity > 0.001) {
        v.copy(world).project(camera);
        if (v.z > 1) opacity = 0;
        const x = (v.x * 0.5 + 0.5) * size.width;
        const y = (-v.y * 0.5 + 0.5) * size.height;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
      const o = opacity.toFixed(3);
      if (el.style.opacity !== o) {
        el.style.opacity = o;
        el.style.visibility = opacity > 0.001 ? 'visible' : 'hidden';
      }
    }
  });
  return null;
}
