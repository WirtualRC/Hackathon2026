/** Pointer cursor for hoverable scene objects. */
export function setPointer(active: boolean): void {
  document.body.style.cursor = active ? 'pointer' : '';
}
