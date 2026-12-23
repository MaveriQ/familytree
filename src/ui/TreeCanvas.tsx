'use client';

import '@xyflow/react/dist/style.css';
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ReactFlow, ReactFlowProvider, ViewportPortal, useReactFlow, useViewport, useViewportStore, type Node, type NodeProps } from '@xyflow/react';
import type { Sex, Tree } from '@/domain/types';
import { relationshipAt, type MenuTarget } from '@/edit/hit-test';
import { BOX, type Layout } from '@/layout/types';

const SEX_COLOUR: Record<Sex, string> = { male: '#d9eafa', female: '#f8dce9', other: '#ffffff', unknown: '#ffffff' };
const MIN_START_ZOOM = 0.7;
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 2;

interface Handlers {
  onSelect: (id: string) => void;
  onOpenFold: (key: string) => void;
  onOpenCouple?: (familyId: string) => void;
  onMenu?: (target: MenuTarget, x: number, y: number, trigger: HTMLElement) => void;
  onCloseMenu?: () => void;
}
const HandlersContext = createContext<Handlers>({ onSelect: () => {}, onOpenFold: () => {} });

type PersonData = { id: string; name: string; sex: Sex; placeholder: boolean; selected: boolean };
type FoldData = { key: string; label: string };
type PillData = { personId: string; text: string };
type LabelData = { familyId: string; lines: string[]; related: boolean };

function PersonNode({ data }: NodeProps) {
  const d = data as PersonData;
  const h = useContext(HandlersContext);
  return (
    <button
      type="button"
      className={`box${d.placeholder ? ' placeholder' : ''}${d.selected ? ' selected' : ''}`}
      style={{ background: d.placeholder ? '#fff' : SEX_COLOUR[d.sex] }}
      data-person={d.id}
      dir="auto"
      title={d.name}
      aria-current={d.selected ? 'true' : undefined}
      onClick={() => h.onSelect(d.id)}
      onKeyDown={(event) => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        const box = event.currentTarget.getBoundingClientRect();
        h.onMenu?.({ person: d.id }, box.left, box.bottom, event.currentTarget);
      }}
    >
      <span className="name">{d.name}</span>
    </button>
  );
}
function FoldNode({ data }: NodeProps) {
  const d = data as FoldData;
  const h = useContext(HandlersContext);
  return <button type="button" className="fold" onClick={() => h.onOpenFold(d.key)}>{d.label}</button>;
}
function PillNode({ data }: NodeProps) {
  const d = data as PillData;
  const h = useContext(HandlersContext);
  return <button type="button" className="pill" onClick={() => h.onSelect(d.personId)}>{d.text}</button>;
}
function LabelNode({ data }: NodeProps) {
  const d = data as LabelData;
  const h = useContext(HandlersContext);
  return (
    <button type="button" className={`tlabel${d.related ? ' related' : ''}`} data-family={d.familyId} onClick={() => h.onOpenCouple?.(d.familyId)}>
      {d.lines.length === 1 ? d.lines[0] : d.lines.map((l, i) => <span key={i}>{l}</span>)}
    </button>
  );
}
const nodeTypes = { person: PersonNode, fold: FoldNode, pill: PillNode, label: LabelNode };

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Viewport({ layout, selected, viewKey, homePerson, onSelect }: {
  layout: Layout;
  selected: string;
  viewKey: string;
  homePerson: string | null;
  onSelect: (id: string) => void;
}) {
  const { setViewport, getViewport, zoomIn, zoomOut } = useReactFlow();
  const { zoom: currentZoom } = useViewport();
  const width = useViewportStore((s) => s.width);
  const height = useViewportStore((s) => s.height);
  const ready = width > 0 && height > 0;

  const fitAll = () => {
    const b = layout.bounds, pad = 32;
    const zoom = Math.min((width - 2 * pad) / b.w, (height - 2 * pad) / b.h, 1.2);
    void setViewport({ zoom, x: width / 2 - zoom * (b.x + b.w / 2), y: height / 2 - zoom * (b.y + b.h / 2) });
  };
  useEffect(() => {
    if (!ready) return;
    const b = layout.bounds, pad = 32;
    const zoom = Math.min((width - 2 * pad) / b.w, (height - 2 * pad) / b.h, 1.2);
    if (zoom >= MIN_START_ZOOM) { fitAll(); return; }
    void setViewport({ zoom: MIN_START_ZOOM, x: width / 2 - MIN_START_ZOOM * me.x, y: height / 2 - MIN_START_ZOOM * me.y });
    // Only when the view changes, not on every resize or click inside it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey, ready]);

  const me = layout.boxes.find((x) => x.personId === selected) ?? layout.boxes[0];

  // Keep the selected person on screen when the selection or the canvas size changes:
  // keep the zoom, and pan only as far as needed.
  const toolsRef = useRef<HTMLDivElement>(null);
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (lastKey.current !== viewKey) { lastKey.current = viewKey; return; } // the view was just placed
    const v = getViewport();
    const margin = 24, clearance = 8;
    const left = me.x * v.zoom + v.x - (BOX.w / 2) * v.zoom;
    const right = left + BOX.w * v.zoom;
    const top = me.y * v.zoom + v.y - (BOX.h / 2) * v.zoom;
    const bottom = top + BOX.h * v.zoom;
    let dx = 0, dy = 0;
    if (left < margin) dx = margin - left; else if (right > width - margin) dx = width - margin - right;
    if (top < margin) dy = margin - top; else if (bottom > height - margin) dy = height - margin - bottom;
    // The zoom buttons sit on top of the canvas: never leave the selected box underneath them.
    const tools = toolsRef.current, host = tools?.parentElement;
    if (tools && host) {
      const t = tools.getBoundingClientRect(), h = host.getBoundingClientRect();
      const ob = { l: t.left - h.left - clearance, r: t.right - h.left + clearance, t: t.top - h.top - clearance, b: t.bottom - h.top + clearance };
      const l2 = left + dx, r2 = right + dx, t2 = top + dy, b2 = bottom + dy;
      if (l2 < ob.r && ob.l < r2 && t2 < ob.b && ob.t < b2) {
        const down = ob.b - t2;                       // move down until the box clears the buttons
        if (b2 + down <= height - margin) dy += down;
        else dx -= r2 - ob.l;                         // no room below: move left of them
      }
    }
    if (dx || dy) void setViewport({ zoom: v.zoom, x: v.x + dx, y: v.y + dy }, { duration: 150 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, width, height]);

  const centreOnPerson = (person: typeof me) => {
    const zoom = Math.max(getViewport().zoom, 0.9);
    const tools = toolsRef.current;
    const host = tools?.parentElement;
    let centerY = height / 2;
    if (tools && host) {
      const toolbar = tools.getBoundingClientRect();
      const canvas = host.getBoundingClientRect();
      if (width / 2 + BOX.w * zoom / 2 > toolbar.left - canvas.left - 8) {
        const halfHeight = BOX.h * zoom / 2;
        centerY = Math.min(height - halfHeight, Math.max(centerY, toolbar.bottom - canvas.top + 9 + halfHeight));
      }
    }
    void setViewport({ zoom, x: width / 2 - zoom * person.x, y: centerY - zoom * person.y }, { duration: 150 });
  };

  return (
    <div className="canvas-tools nopan" ref={toolsRef}>
      <div className="zoom-bar" role="group" aria-label="Tree zoom">
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => void zoomOut()}><Icon d="M5 12h14" /></button>
        <span data-testid="zoom-level">{Math.round(currentZoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => void zoomIn()}><Icon d="M5 12h14M12 5v14" /></button>
        <button type="button" className="divided" aria-label="Fit" title="Fit" onClick={fitAll}><Icon d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></button>
        <button type="button" className="divided" aria-label="Home Person" title="Home Person" disabled={!homePerson} onClick={() => {
          if (!homePerson) return;
          onSelect(homePerson);
          const homeBox = layout.boxes.find((box) => box.personId === homePerson);
          if (homeBox) centreOnPerson(homeBox);
        }}><Icon d="M3 11l9-8 9 8M5 9.5V21h5v-6h4v6h5V9.5" /></button>
      </div>
    </div>
  );
}

export interface TreeCanvasProps {
  tree: Tree;
  layout: Layout;
  selected: string;
  homePerson: string | null;
  onSelect: (id: string) => void;
  onOpenFold: (key: string) => void;
  onOpenCouple?: (familyId: string) => void;
  onMenu?: (target: MenuTarget, x: number, y: number, trigger: HTMLElement) => void;
  onCloseMenu?: () => void;
  /** The view is moved only when this changes. */
  viewKey: string;
}

function Inner({ tree, layout, selected, homePerson, onSelect, onOpenFold, onOpenCouple, onMenu, onCloseMenu, viewKey }: TreeCanvasProps): ReactNode {
  const flow = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const pinch = useRef({ touching: false, start: null as { zoom: number; x: number; y: number } | null });
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const state = pinch.current;
    const trackTouch = (event: TouchEvent) => { state.touching = event.touches.length > 0; };
    const start = (event: Event) => {
      if (state.touching) return;
      event.preventDefault();
      state.start = flow.getViewport();
    };
    const change = (event: Event) => {
      const gesture = state.start;
      if (!gesture || state.touching) return;
      const { scale, clientX, clientY } = event as MouseEvent & { scale: number };
      if (!Number.isFinite(scale) || scale <= 0) return;
      event.preventDefault();
      const bounds = canvas.getBoundingClientRect();
      const x = clientX - bounds.left;
      const y = clientY - bounds.top;
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, gesture.zoom * scale));
      const ratio = zoom / gesture.zoom;
      void flow.setViewport({ zoom, x: x - (x - gesture.x) * ratio, y: y - (y - gesture.y) * ratio });
    };
    const end = () => { state.start = null; };

    // Desktop Safari also reports trackpad pinches as gesture events.
    const touchEvents = ['touchstart', 'touchend', 'touchcancel'] as const;
    for (const type of touchEvents) canvas.addEventListener(type, trackTouch, { capture: true, passive: true });
    canvas.addEventListener('gesturestart', start, { passive: false });
    canvas.addEventListener('gesturechange', change, { passive: false });
    canvas.addEventListener('gestureend', end);
    return () => {
      for (const type of touchEvents) canvas.removeEventListener(type, trackTouch, true);
      canvas.removeEventListener('gesturestart', start);
      canvas.removeEventListener('gesturechange', change);
      canvas.removeEventListener('gestureend', end);
    };
  }, [flow]);
  const nodes = useMemo<Node[]>(() => {
    const out: Node[] = [];
    const place = (id: string, type: string, x: number, y: number, w: number, h: number, data: object) =>
      out.push({ id, type, position: { x: x - w / 2, y: y - h / 2 }, width: w, height: h, style: { width: w, height: h }, data: data as Record<string, unknown>, draggable: false, selectable: false, focusable: false, zIndex: 10 });
    for (const l of layout.lines) {
      if (l.label) place(`l:${l.id}`, 'label', l.label.x, l.label.y, l.label.w, l.label.h, { familyId: l.familyId, lines: l.label.lines, related: l.related } satisfies LabelData);
    }
    for (const b of layout.boxes) {
      const p = tree.people.get(b.personId)!;
      place(`p:${b.personId}`, 'person', b.x, b.y, BOX.w, BOX.h, { id: p.id, name: p.name, sex: p.sex, placeholder: p.placeholder, selected: p.id === selected } satisfies PersonData);
    }
    for (const f of layout.folds) place(`f:${f.key}`, 'fold', f.x, f.y, BOX.w, BOX.h, { key: f.key, label: f.label } satisfies FoldData);
    for (const p of layout.pills) place(`pill:${p.personId}:${p.side}`, 'pill', p.x, p.y, p.w, p.h, { personId: p.personId, text: p.text } satisfies PillData);
    return out;
  }, [tree, layout, selected]);

  return (
    <HandlersContext.Provider value={{ onSelect, onOpenFold, onOpenCouple, onMenu }}>
      <ReactFlow
        ref={canvasRef}
        style={{ touchAction: 'none' }}
        onMoveStart={onCloseMenu}
        onContextMenu={(event) => {
          const origin = event.target;
          if (!(origin instanceof HTMLElement) || origin.closest('input,textarea,.fold,.pill')) return;
          const card = origin.closest<HTMLElement>('[data-person]');
          const label = origin.closest<HTMLElement>('[data-family]');
          const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
          const target = card?.dataset.person ? { person: card.dataset.person } :
            label?.dataset.family ? { family: label.dataset.family } :
            relationshipAt(layout, point.x, point.y, 7 / flow.getZoom());
          if (!target || !onMenu) return;
          event.preventDefault();
          onMenu(target, event.clientX, event.clientY, card ?? label ?? origin);
        }}
        nodes={nodes}
        edges={[]}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        zoomOnPinch
        zoomOnDoubleClick={false}
      >
        <ViewportPortal>
          <svg style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }} width={1} height={1} aria-hidden="true">
            {layout.lines.map((l) => (
              <polyline
                key={l.id}
                points={l.points.map(([x, y]) => `${x},${y}`).join(' ')}
                fill="none"
                stroke={l.related ? '#b0476f' : '#627c6d'}
                strokeWidth={l.related ? 3 : 1.6}
                strokeDasharray={l.dashed ? '6 4' : undefined}
                strokeLinejoin="round"
              />
            ))}
            {layout.junctions.map((j) => <circle key={j.familyId} cx={j.x} cy={j.y} r={3.5} fill="#627c6d" />)}
          </svg>
        </ViewportPortal>
        <Viewport layout={layout} selected={selected} viewKey={viewKey} homePerson={homePerson} onSelect={onSelect} />
      </ReactFlow>
    </HandlersContext.Provider>
  );
}

export default function TreeCanvas(props: TreeCanvasProps) {
  return (
    <div data-testid="tree" style={{ position: 'absolute', inset: 0 }}>
      <ReactFlowProvider>
        <Inner {...props} />
      </ReactFlowProvider>
    </div>
  );
}
