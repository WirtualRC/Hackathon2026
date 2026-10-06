import type { ThreeEvent } from '@react-three/fiber';
import { type ObjectRef, useUiStore } from '../store/ui';

/** Pointer cursor for hoverable scene objects. */
export function setPointer(active: boolean): void {
  document.body.style.cursor = active ? 'pointer' : '';
}

/** Pointer travel (px) above which a press is a camera drag, not a click. */
export const CLICK_TOLERANCE_PX = 5;

/** onClick handler that selects `ref`, ignoring camera drags. */
export function selectOnClick(ref: ObjectRef) {
  return (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > CLICK_TOLERANCE_PX) return;
    e.stopPropagation();
    useUiStore.getState().select(ref);
  };
}

/** Hover handlers that set the UI hover target and the pointer cursor. */
export function hoverHandlers(ref: ObjectRef) {
  return {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      useUiStore.getState().setHovered(ref);
      setPointer(true);
    },
    onPointerOut: () => {
      useUiStore.getState().clearHovered(ref);
      setPointer(false);
    },
  };
}
