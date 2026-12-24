'use client';

import { useRouter } from 'next/navigation';
import { saveStartingPerson } from '@/app/editor/actions';
import { saveTourSeen } from '@/app/settings/actions';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { findKinship } from '@/domain/kinship';
import type { Check } from '@/domain/checks';
import { birthFamily, familiesAsChild, fromData } from '@/domain/tree';
import type { Tree, TreeData } from '@/domain/types';
import { layoutFocus } from '@/layout/focus';
import type { MenuTarget } from '@/edit/hit-test';
import type { Layout } from '@/layout/types';
import { layoutWhole } from '@/layout/whole';
import { AddPerson, DetailPanel } from './editor/EditPanel';
import FamilyMergePanel from './editor/FamilyMergePanel';
import ParentLinkForm from './editor/ParentLinkForm';
import RemovalPanel from './editor/RemovalPanel';
import MergePanel from './editor/MergePanel';
import PersonSearch from './editor/PersonSearch';
import NavLinks from './NavLinks';
import PersonPanel from './PersonPanel';
import PanelResizeHandle, { DEFAULT_PANEL_WIDTH, MIN_PANEL_WIDTH, MIN_TREE_WIDTH, RESIZE_HANDLE_WIDTH } from './PanelResizeHandle';
import TreeCanvas from './TreeCanvas';
import ActionTabs, { type ActionTab } from './ActionTabs';
import Tour from './tour/Tour';
import { tourSteps, type TourStep } from './tour/steps';

import { defaultViewKey, store, useStored } from './tree-preferences';
import { useBrowserHomePerson } from './useBrowserHomePerson';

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

export default function TreeApp({ approvals, data, start, checks: problems, storeKey, can, notice, account, requestedPerson, version, homePerson, homeNeverSet, showTour }: { showTour: boolean; approvals: number; data: TreeData; start: string; checks: Check[]; storeKey: string; can: string[]; notice: string | null; account?: React.ReactNode; requestedPerson?: string; version: number; homePerson: string | null; homeNeverSet: boolean }) {
  const router = useRouter();
  const [editorMessage, setEditorMessage] = useState('');
  const baseTree = useMemo(() => fromData(data), [data]);
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  useBrowserHomePerson(storeKey, homeNeverSet, (id) => baseTree.people.has(id));
  const panelWidthKey = `familytree.panel-width.${storeKey}`;
  const savedPanelWidth = Number(useStored(panelWidthKey));
  const [dragPanelWidth, setDragPanelWidth] = useState<number | null>(null);
  const preferredPanelWidth = dragPanelWidth ?? (Number.isFinite(savedPanelWidth) && savedPanelWidth >= MIN_PANEL_WIDTH
    ? savedPanelWidth : DEFAULT_PANEL_WIDTH);
  const me = homePerson && baseTree.people.has(homePerson) ? homePerson : null;
  // With none of their own, the home icon still goes to the tree's starting person; "your ..." wording does not use it.
  const homeTarget = me ?? (baseTree.people.has(start) ? start : null);
  const tree = baseTree;
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked && baseTree.people.has(picked) ? picked : requestedPerson && baseTree.people.has(requestedPerson) ? requestedPerson : me ?? start;
  const defaultView = useStored(defaultViewKey(storeKey));
  const [viewOverride, setMode] = useState<Mode | null>(null);
  const mode = viewOverride ?? (defaultView === 'whole' ? 'whole' : 'around');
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

  const around = useMemo(() => layoutFocus(tree, selected, opened), [tree, selected, opened]);
  useEffect(() => {
    if (mode !== 'whole') return;
    let live = true;
    layoutWhole(tree).then((layout) => { if (live) setWhole({ tree, layout }); }).catch(() => { if (live) setWholeFailed(true); });
    return () => { live = false; };
  }, [mode, tree]);

  const [menu, setMenu] = useState<{ target: MenuTarget; x: number; y: number; trigger: HTMLElement } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<{ person: string; name: ActionTab['id'] } | null>(null);
  const [openedFamily, setOpenedFamily] = useState<{ selected: string; family: string; person: string; child?: string } | null>(null);
  const familyDetail = openedFamily?.selected === selected && tree.families.has(openedFamily.family) ? openedFamily : null;
  const select = useCallback((id: string) => {
    setPicked(id);
    setExplain(null);
    setOpenedFamily(null);
  }, []);
  const openFold = useCallback((key: string) => setOpened((s) => new Set(s).add(key)), []);
  const openCouple = useCallback((familyId: string) => {
    setOpenedFamily(null);
    setExplain(familyId);
    setPanelOpen(true);
  }, []);
  function closeMenu(restore = false) {
    if (restore) menu?.trigger.focus();
    setMenu(null);
  }
  function openMenu(target: MenuTarget, x: number, y: number, trigger: HTMLElement) {
    setMenu({ target, x, y, trigger });
  }
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector('button')?.focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenu(null);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [menu]);
  function openPersonAction(person: string, name: ActionTab['id'] | null) {
    select(person);
    setPanelOpen(true);
    setTab(name ? { person, name } : null);
    closeMenu(true);
    panelRef.current?.scrollTo({ top: 0 });
  }
  function showFamily(familyId: string, child?: string) {
    const family = tree.families.get(familyId);
    const person = child ?? family?.partners[0] ?? family?.children[0]?.personId;
    if (!person) return;
    setOpenedFamily({ selected, family: familyId, person, child });
    setExplain(familyId);
    setPanelOpen(true);
    closeMenu(true);
  }

  // Whom the tour is about is fixed when it starts, so it does not change under the person reading it.
  const [tour, setTour] = useState(() => showTour ? { person: me ?? selected, steps: tourSteps({ id: me ?? selected, isHome: !!me }) } : null);
  const tourPerson = tour?.person;
  const showStop = useCallback((step: TourStep) => {
    if (!tourPerson) return;
    select(tourPerson);
    setMode('around');
    setPanelOpen(step.panel);
    setTab(step.tab ? { person: tourPerson, name: step.tab } : null);
    setMenu(null);
  }, [tourPerson, select]);
  function markTourSeen() {
    // If this fails, the tour simply shows again next time.
    void saveTourSeen(true).then((result) => { if ('ok' in result) router.refresh(); }).catch(() => {});
  }
  function endTour() {
    setTour(null);
    // Back to the person and view that were asked for: nothing could be picked before the tour began.
    setPicked(null);
    setMode(null);
    setPanelOpen(false);
    setTab(null);
  }

  const currentFamily = familyDetail ? tree.families.get(familyDetail.family) : undefined;
  const duplicateFamilies = currentFamily?.partners.length === 2 ? [...tree.families.values()].filter((entry) =>
    entry.id !== currentFamily.id && entry.partners.length === 2 &&
    currentFamily.partners.every((id) => entry.partners.includes(id))).map((entry) => ({
    id: entry.id,
    label: entry.children.map((child) => tree.people.get(child.personId)?.name ?? 'Unknown').join(', ') || 'No recorded children',
  })) : [];
  const wholeReady = whole && whole.tree === tree ? whole.layout : null;

  return (
    <div className="app">
      <header className="bar" ref={barRef}>
        <h1>Family tree</h1>
        <NavLinks approvals={approvals} can={can} current="tree" />
        <PersonSearch onSelect={select} />
        <div className="seg" role="group" aria-label="View">
          <button type="button" aria-pressed={mode === 'around'} onClick={() => setMode('around')}>Around a person</button>
          <button type="button" aria-pressed={mode === 'whole'} onClick={() => setMode('whole')}>Whole tree</button>
        </div>
        <div className="notice">
          {editorMessage && <span role="status">{editorMessage}</span>}
          {notice && <span role="status">{notice}</span>}
          {problems.length > 0 && (
            <button type="button" className="link" onClick={() => setShowProblems((v) => !v)}>
              {problems.length === 1 ? '1 thing to check' : `${problems.length} things to check`}
            </button>
          )}
        </div>
        {account && <div className="account" data-tour="account">{account}</div>}
      </header>
      {showProblems && (
        <section className="problems" aria-label="Things to check">
          <h2>Things to check</h2>
          <ul>{problems.map((p, i) => <li key={i} dir="auto">{p.message}</li>)}</ul>
        </section>
      )}
      <div className="main" style={{
        '--details-width': `${preferredPanelWidth}px`,
        '--details-min-width': `${MIN_PANEL_WIDTH}px`,
        '--tree-min-width': `${MIN_TREE_WIDTH}px`,
        '--resize-handle-width': `${RESIZE_HANDLE_WIDTH}px`,
      } as CSSProperties}>
        <div className="canvas">
          <div className="tree-counts" role="group" aria-label="Tree totals">
            <span>{tree.people.size} {tree.people.size === 1 ? 'person' : 'people'}</span>
            <span>{tree.families.size} {tree.families.size === 1 ? 'family' : 'families'}</span>
          </div>
          {mounted && mode === 'around' && (
            <TreeCanvas
              key="around"
              tree={tree}
              layout={around}
              selected={selected}
              homePerson={homeTarget}
              onSelect={select}
              onOpenFold={openFold}
              onOpenCouple={openCouple} onMenu={openMenu} onCloseMenu={() => closeMenu()}
              viewKey={`around:${selected}:${[...opened].join('|')}`}
            />
          )}
          {mounted && mode === 'whole' && wholeReady && (
            <TreeCanvas key="whole" tree={tree} layout={wholeReady} selected={selected} homePerson={homeTarget} onSelect={select} onOpenFold={openFold} onOpenCouple={openCouple} onMenu={openMenu} onCloseMenu={() => closeMenu()} viewKey="whole" />
          )}
          {mode === 'whole' && !wholeReady && (
            <div className="loading">{wholeFailed ? "The whole tree couldn't be drawn. Try Around a person instead." : 'Laying out the whole tree…'}</div>
          )}
        </div>
        <PanelResizeHandle panelId="person-details-panel" preferredWidth={preferredPanelWidth}
          onResize={setDragPanelWidth} onCommit={(width) => store(panelWidthKey, String(width))} />
        <aside aria-label="Selected person" id="person-details-panel" ref={panelRef} className={`panel${panelOpen ? ' open' : ''}`} data-testid="panel">
          <PersonPanel tree={tree} personId={selected} me={me} onSelect={select}
            onHeadingClick={() => setPanelOpen((v) => !v)} open={panelOpen}
            more={
              <button type="button" className="more" aria-label="More actions" title="More actions" aria-haspopup="true" onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                openMenu({ person: selected }, box.right - 225, box.bottom, event.currentTarget);
              }}>⋯</button>
            }>
            <ActionTabs
              active={tab?.person === selected ? tab.name : null}
              onChange={(name) => setTab(name ? { person: selected, name } : null)}
              tabs={[
                { id: 'details', label: 'Details and facts', content: <DetailPanel key={selected} id={selected} /> },
                ...(can.includes('edit') ? [{ id: 'add' as const, label: 'Add relative', content: <AddPerson key={selected} tree={tree} anchor={selected} version={version} onSaved={select} /> }] : []),
                { id: 'links', label: 'Family links', content: (
                  <ul className="family-links">{[...tree.families.values()].filter((family) => family.partners.includes(selected) ||
                    family.children.some((child) => child.personId === selected)).map((family) => {
                    const child = family.children.find((link) => link.personId === selected);
                    return <li key={family.id}><button type="button" dir="auto" onClick={() => showFamily(family.id, child?.personId)}>
                      {family.partners.map((id) => tree.people.get(id)?.name).filter(Boolean).join(' and ') || 'Parents unknown'}
                      {' · '}{family.children.length} children
                    </button></li>;
                  })}</ul>) },
                ...(can.includes('merge') ? [{ id: 'merge' as const, label: 'Merge with another person', content: <MergePanel key={selected} person={selected} /> }] : []),
                ...(can.includes('edit') ? [{ id: 'remove' as const, label: 'Delete person', danger: true, content: <RemovalPanel key={selected} target={{ person: selected }} /> }] : []),
              ]}
            />
            {familyDetail && <details open key={JSON.stringify([familyDetail.family, familyDetail.child])}>
              <summary>Relationship details</summary>
              <p dir="auto">{currentFamily?.partners.map((id) => tree.people.get(id)?.name).filter(Boolean).join(' and ') || 'Parents unknown'}</p>
              <DetailPanel id={familyDetail.person} family={familyDetail.family} />
              {can.includes('merge') && duplicateFamilies.length > 0 && <FamilyMergePanel survivor={familyDetail.family} candidates={duplicateFamilies} />}
              {can.includes('edit') && tree.families.get(familyDetail.family)?.children
                .filter((child) => !familyDetail.child || child.personId === familyDetail.child)
                .map((child) => <ParentLinkForm key={child.personId} family={familyDetail.family} child={child.personId}
                  current={child.link} name={tree.people.get(child.personId)?.name ?? 'Unknown'} version={version} />)}
              {can.includes('edit') && familyDetail.child && <RemovalPanel key={familyDetail.child}
                target={{ person: familyDetail.child, family: familyDetail.family, link: 'child' }} />}
            </details>}
            {explain && <Explanation tree={tree} familyId={explain} />}
          </PersonPanel>
        </aside>
      </div>
      {mounted && tour && <Tour steps={tour.steps} onStep={showStop} onSeen={markTourSeen} onClose={endTour} />}
      {menu && <div className="tree-menu" ref={menuRef} role="group" aria-label="Tree actions"
        style={{ left: Math.max(4, Math.min(menu.x, window.innerWidth - 230)), top: Math.max(4, Math.min(menu.y, window.innerHeight * 0.55 - 8)) }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') closeMenu(true);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const buttons = [...event.currentTarget.querySelectorAll('button')];
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            buttons[(index + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
            event.preventDefault();
          }
        }}>
        {'person' in menu.target ? (() => {
          const id = menu.target.person;
          return <>
            <strong dir="auto">{tree.people.get(id)?.name}</strong>
            <button type="button" onClick={() => openPersonAction(id, null)}>View details</button>
            {can.includes('edit') && <>
              <button type="button" onClick={() => openPersonAction(id, 'details')}>Edit details</button>
              <button type="button" onClick={() => openPersonAction(id, 'add')}>Add relative</button>
            </>}
            {can.includes('members') && <button type="button" onClick={() => {
              closeMenu(true);
              void saveStartingPerson(id).then((result) => {
                setEditorMessage(result.ok ? 'Starting person saved.' : result.error);
                if (result.ok) router.refresh();
              }).catch(() => setEditorMessage('The starting person could not be saved.'));
            }}>Set as starting person</button>}
            {can.includes('merge') && <button type="button" onClick={() => openPersonAction(id, 'merge')}>Merge…</button>}
            {can.includes('edit') && <button type="button" className="warn" onClick={() => openPersonAction(id, 'remove')}>Delete…</button>}
          </>;
        })() : ('candidates' in menu.target ? menu.target.candidates : [menu.target]).map(({ family, child }) => {
          const names = tree.families.get(family)?.partners.map((id) => tree.people.get(id)?.name).filter(Boolean).join(' and ');
          return <button key={family + '/' + (child ?? '')} type="button" dir="auto" onClick={() => showFamily(family, child)}>
            {child ? tree.people.get(child)?.name + ' · ' : ''}{names || 'Family with unknown parents'}
          </button>;
        })}
        <button type="button" onClick={() => closeMenu(true)}>Close</button>
      </div>}
    </div>
  );
}
