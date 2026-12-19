'use client';

import { useEffect, useRef, useState } from 'react';

export const DEFAULT_PANEL_WIDTH = 420;
export const MIN_PANEL_WIDTH = 260;
export const MIN_TREE_WIDTH = 300;
export const RESIZE_HANDLE_WIDTH = 12;

export default function PanelResizeHandle({ panelId, preferredWidth, onResize, onCommit }: {
  panelId: string;
  preferredWidth: number;
  onResize: (width: number | null) => void;
  onCommit: (width: number) => void;
}) {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; startX: number; startWidth: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [upperLimit, setUpperLimit] = useState(DEFAULT_PANEL_WIDTH);

  useEffect(() => {
    const layout = handle.current?.parentElement;
    if (!layout) return;
    const update = () => setUpperLimit(Math.max(MIN_PANEL_WIDTH, layout.clientWidth - MIN_TREE_WIDTH - RESIZE_HANDLE_WIDTH));
    const observer = new ResizeObserver(update);
    observer.observe(layout);
    update();
    return () => observer.disconnect();
  }, []);

  function clamp(width: number) {
    return Math.round(Math.max(MIN_PANEL_WIDTH, Math.min(upperLimit, width)));
  }

  const current = clamp(preferredWidth);

  function clearDrag() {
    drag.current = null;
    setDragging(false);
    onResize(null);
  }

  return (
    <div
      ref={handle}
      className="panel-resize-handle"
      data-dragging={dragging || undefined}
      role="separator"
      tabIndex={0}
      aria-label="Resize details panel"
      aria-orientation="vertical"
      aria-controls={panelId}
      aria-valuemin={MIN_PANEL_WIDTH}
      aria-valuemax={upperLimit}
      aria-valuenow={current}
      title="Drag to resize · Arrow keys to adjust · Double-click to reset"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, startX: event.clientX, startWidth: current };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const resize = drag.current;
        if (!resize || resize.pointer !== event.pointerId) return;
        onResize(clamp(resize.startWidth + resize.startX - event.clientX));
      }}
      onPointerUp={(event) => {
        const resize = drag.current;
        if (!resize || resize.pointer !== event.pointerId) return;
        if (event.clientX !== resize.startX) onCommit(clamp(resize.startWidth + resize.startX - event.clientX));
        clearDrag();
      }}
      onLostPointerCapture={(event) => {
        if (drag.current?.pointer === event.pointerId) clearDrag();
      }}
      onDoubleClick={() => onCommit(DEFAULT_PANEL_WIDTH)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 60 : 20;
        let width: number;
        switch (event.key) {
          case 'ArrowLeft': width = current + step; break;
          case 'ArrowRight': width = current - step; break;
          case 'Home': width = MIN_PANEL_WIDTH; break;
          case 'End': width = upperLimit; break;
          default: return;
        }
        event.preventDefault();
        onCommit(clamp(width));
      }}
    />
  );
}
