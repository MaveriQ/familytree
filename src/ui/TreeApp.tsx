'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { findKinship } from '@/domain/kinship';
import { birthFamily, familiesAsChild, fromData, markCouplesMarried } from '@/domain/tree';
import type { Tree, TreeData } from '@/domain/types';
import type { Problem } from '@/gedcom/to-tree';
import { layoutFocus } from '@/layout/focus';
import type { Layout } from '@/layout/types';
import { layoutWhole } from '@/layout/whole';
import PersonPanel from './PersonPanel';
import TreeCanvas from './TreeCanvas';

type Mode = 'around' | 'whole';

function Explanation({ tree, familyId }: { tree: Tree; familyId: string }) {
  const fam = tree.families.get(familyId);
  const name = (id: string) => tree.people.get(id)?.name ?? id;
  if (!fam || fam.partners.length !== 2) return null;
  const [a, b] = fam.partners;
  const k = findKinship(tree, a, b);
  if (!k) return null;
  const chain = (path: string[]) =>
    path.map((id, i) => {
      if (i === 0) return name(id);
      const child = path[i - 1];
      const link = familiesAsChild(tree, child).find((f) => f.id === birthFamily(tree, child)?.id)?.children.find((c) => c.personId === child)?.link;
      return `child of ${name(id)}${link === 'not-stated' ? ' (not confirmed as birth)' : ''}`;
    }).join(', ');
  const lines: string[] = [];
  let summary: string;
  if (k.up === 0 || k.down === 0) {
    lines.push(chain(k.down === 0 ? k.pathA : k.pathB));
    summary = `${name(k.down === 0 ? b : a)} is a direct ancestor of ${name(k.down === 0 ? a : b)}.`;
  } else {
    lines.push(chain(k.pathA), chain(k.pathB));
    const x = k.pathA[k.pathA.length - 1], y = k.pathB[k.pathB.length - 1];
    const sx = tree.people.get(x)?.sex, sy = tree.people.get(y)?.sex;
    const word = sx === 'male' && sy === 'male' ? 'brothers' : sx === 'female' && sy === 'female' ? 'sisters'
      : (sx === 'male' && sy === 'female') || (sx === 'female' && sy === 'male') ? 'brother and sister' : 'siblings';
    summary = `${name(x)} and ${name(y)} are ${k.half ? 'half ' : ''}${word}.`;
  }
  return (
    <section className="explain">
      <h3>How they are related</h3>
      {lines.map((l, i) => <p key={i} dir="auto">{l}</p>)}
      <p dir="auto"><strong>{summary}</strong></p>
      {k.ways > 1 && <p>They are related in other ways too.</p>}
    </section>
  );
}

const subscribe = (notify: () => void) => {
  window.addEventListener('storage', notify);
  window.addEventListener('familytree-storage', notify);
  return () => { window.removeEventListener('storage', notify); window.removeEventListener('familytree-storage', notify); };
};
const useStored = (key: string) => useSyncExternalStore(subscribe, () => window.localStorage.getItem(key), () => null);
const store = (key: string, value: string | null) => {
  if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value);
  window.dispatchEvent(new Event('familytree-storage'));
};

export default function TreeApp({ data, start, problems, fileKey }: { data: TreeData; start: string; problems: Problem[]; fileKey: string }) {
  const baseTree = useMemo(() => fromData(data), [data]);
  const meKey = `familytree.me.${fileKey}`;
  const marriedKey = `familytree.married.${fileKey}`;
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const married = useStored(marriedKey) === 'yes';
  const savedMe = useStored(meKey);
  const me = savedMe && baseTree.people.has(savedMe) ? savedMe : null; // ignored if they aren't in this file
  const tree = useMemo(() => (married ? markCouplesMarried(baseTree) : baseTree), [baseTree, married]);
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked && baseTree.people.has(picked) ? picked : me ?? start;
  const [mode, setMode] = useState<Mode>('around');
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const [explain, setExplain] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [wholeFailed, setWholeFailed] = useState(false);
  const [whole, setWhole] = useState<{ tree: Tree; layout: Layout } | null>(null);

  const barRef = useRef<HTMLElement>(null);
  useEffect(() => { // the open panel on a phone must leave room for the header and a usable canvas
    const el = barRef.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty('--bar-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => { panelRef.current?.scrollTo({ top: 0 }); }, [selected]); // a new person starts at the top
  useEffect(() => { if (explain) panelRef.current?.querySelector('.explain')?.scrollIntoView({ block: 'nearest' }); }, [explain]);

  const setMe = (id: string | null) => {
    setPicked(selected); // keep looking at the same person
    store(meKey, id);
  };
  const setMarriedSaved = (v: boolean) => store(marriedKey, v ? 'yes' : null);

  const around = useMemo(() => layoutFocus(tree, selected, opened), [tree, selected, opened]);
  useEffect(() => {
    if (mode !== 'whole') return;
    let live = true;
    layoutWhole(tree).then((layout) => { if (live) setWhole({ tree, layout }); }).catch(() => { if (live) setWholeFailed(true); });
    return () => { live = false; };
  }, [mode, tree]);

  const select = useCallback((id: string) => { setPicked(id); setExplain(null); }, []);
  const openFold = useCallback((key: string) => setOpened((s) => new Set(s).add(key)), []);
  const openCouple = useCallback((familyId: string) => { setExplain(familyId); setPanelOpen(true); }, []);

  const unmarried = [...baseTree.families.values()].filter((f) => f.partners.length === 2 && f.coupleStatus === 'not-stated').length;
  const wholeReady = whole && whole.tree === tree ? whole.layout : null;

  return (
    <div className="app">
      <header className="bar" ref={barRef}>
        <h1>Family tree</h1>
        <div className="seg" role="group" aria-label="View">
          <button type="button" aria-pressed={mode === 'around'} onClick={() => setMode('around')}>Around a person</button>
          <button type="button" aria-pressed={mode === 'whole'} onClick={() => setMode('whole')}>Whole tree</button>
        </div>
        <div className="notice">
          {unmarried > 0 && !married && (
            <>
              <span>{unmarried === 1 ? '1 couple has no marriage recorded' : `${unmarried} couples have no marriage recorded`}</span>
              <button type="button" className="link" onClick={() => setMarriedSaved(true)}>Show them as married</button>
            </>
          )}
          {unmarried > 0 && married && (
            <>
              <span>{unmarried === 1 ? 'Showing 1 couple as married' : `Showing ${unmarried} couples as married`}</span>
              <button type="button" className="link" onClick={() => setMarriedSaved(false)}>Show as recorded</button>
            </>
          )}
          {problems.length > 0 && (
            <button type="button" className="link" onClick={() => setShowProblems((v) => !v)}>
              {problems.length === 1 ? '1 thing to check in this file' : `${problems.length} things to check in this file`}
            </button>
          )}
        </div>
      </header>
      {showProblems && (
        <section className="problems" aria-label="Things to check">
          <h2>Things to check in this file</h2>
          <ul>{problems.map((p, i) => <li key={i} dir="auto">{p.message}</li>)}</ul>
        </section>
      )}
      <div className="main">
        <div className="canvas">
          {mounted && mode === 'around' && (
            <TreeCanvas
              key="around"
              tree={tree}
              layout={around}
              selected={selected}
              onSelect={select}
              onOpenFold={openFold}
              onOpenCouple={openCouple}
              viewKey={`around:${selected}:${[...opened].join('|')}:${married}`}
            />
          )}
          {mounted && mode === 'whole' && wholeReady && (
            <TreeCanvas key="whole" tree={tree} layout={wholeReady} selected={selected} onSelect={select} onOpenFold={openFold} onOpenCouple={openCouple} viewKey={`whole:${married}`} />
          )}
          {mode === 'whole' && !wholeReady && (
            <div className="loading">{wholeFailed ? "The whole tree couldn't be drawn. Try Around a person instead." : 'Laying out the whole tree…'}</div>
          )}
        </div>
        <aside ref={panelRef} className={`panel${panelOpen ? ' open' : ''}`} data-testid="panel">
          <PersonPanel tree={tree} personId={selected} me={me} onSelect={select} onSetMe={setMe} onHeadingClick={() => setPanelOpen((v) => !v)} open={panelOpen}>
            {explain && <Explanation tree={tree} familyId={explain} />}
          </PersonPanel>
        </aside>
      </div>
    </div>
  );
}
