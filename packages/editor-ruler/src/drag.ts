interface DragHandlers {
  move(event: PointerEvent): void;
  /** `cancelled` is true when the browser took the pointer over (pointercancel). */
  end(event: PointerEvent, cancelled: boolean): void;
}

/**
 * Follows the pointer that pressed `down` until it is released or cancelled.
 * Other pointers (a second finger) are ignored, and no window listener outlives
 * the gesture.
 */
export function trackDrag(
  win: Window,
  down: PointerEvent,
  signal: AbortSignal,
  handlers: DragHandlers,
): void {
  const isOurs = (event: PointerEvent) => event.pointerId === down.pointerId;
  const onMove = (event: PointerEvent) => {
    if (isOurs(event)) handlers.move(event);
  };
  const onEnd = (event: PointerEvent) => {
    if (!isOurs(event)) return;
    win.removeEventListener('pointermove', onMove);
    win.removeEventListener('pointerup', onEnd);
    win.removeEventListener('pointercancel', onEnd);
    handlers.end(event, event.type === 'pointercancel');
  };
  win.addEventListener('pointermove', onMove, { signal });
  win.addEventListener('pointerup', onEnd, { signal });
  win.addEventListener('pointercancel', onEnd, { signal });
}
