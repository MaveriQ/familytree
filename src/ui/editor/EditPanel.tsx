'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { personDetails, saveDetail, savePersonStatus, saveRelative } from '@/app/editor/actions';
import { availableFacts, factPayload, isSexCode, SEX_LABELS, type SexCode } from '@/edit/facts';
import { PARENT_LINKS, PARENT_LINK_LABELS, type Relationship } from '@/edit/relative';
import type { ParentLink, Tree } from '@/domain/types';
import FactActions from './FactActions';
import PersonSearch from './PersonSearch';

type Details = NonNullable<Awaited<ReturnType<typeof personDetails>>>;
type Row = Details['rows'][number];
function SexOptions() {
  return Object.entries(SEX_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>);
}

function InformationSourceField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label>Information source (optional)
    <input maxLength={400} value={value} placeholder="Person, document, or website"
      onChange={(event) => onChange(event.target.value)} />
  </label>;
}

type Conflict = NonNullable<Extract<Awaited<ReturnType<typeof saveDetail>>, { ok: true }>['value']['conflict']>;

export function DetailPanel({ id, family }: { id: string; family?: string }) {
  const router = useRouter();
  const [details, setDetails] = useState<Details | null>(null);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<Row | null>(null);
  const [source, setSource] = useState('');
  const [proposalNote, setProposalNote] = useState('');
  const [statusSource, setStatusSource] = useState('');
  const [conflict, setConflict] = useState<Conflict>();
  function edit(row: Row | null) { setConflict(undefined); setDraft(row); if (!row) { setSource(''); setProposalNote(''); } }
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [status, setStatus] = useState<Details['personStatus']>(null);
  useEffect(() => {
    let live = true;
    void personDetails(id, family).then((value) => {
      if (live) setDetails(value);
    }).catch(() => { if (live) setMessage('Details could not be loaded.'); });
    return () => { live = false; };
  }, [id, family]);

  function change(row: Row) { edit(row); setSource(''); setReveal(false); setMessage(''); }
  const text = draft && ['NAME', 'SEX', 'NOTE'].includes(draft.tag);
  async function save(resolveToken?: string) {
    if (!draft || !details?.token) return;
    setBusy(true);
    try {
      const result = await saveDetail(id, family, details.token, text
        ? { tag: draft.tag as 'NAME' | 'SEX' | 'NOTE', index: draft.index, value: draft.value }
        : { tag: draft.tag, index: draft.index, date: draft.date, place: draft.place, reveal,
          description: factPayload(draft.tag) !== 'event' && draft.value !== details.rows.find((row) => row.index === draft.index)?.value ? draft.value : undefined,
          classification: draft.classification !== details.rows.find((row) => row.index === draft.index)?.classification ? draft.classification : undefined }, resolveToken, source, proposalNote);
      if (result.ok && result.value.conflict) {
        setConflict(result.value.conflict);
        setMessage('Someone saved different values while you were editing.');
        return;
      }
      if (!result.ok) {
        setMessage(result.error);
        if (result.proposalId) {
          edit(null);
          setDetails(await personDetails(id, family));
          router.refresh();
        }
        return;
      }
      setDetails(await personDetails(id, family));
      edit(null);
      setMessage('Saved.');
      router.refresh();
    } catch { setMessage('The change could not be saved.'); }
    finally { setBusy(false); }
  }

  return <section className="editor-fields" aria-label={family ? 'Relationship details' : 'Person details'}>
    <p role="status">{message || (!details ? 'Loading details…' : '')}</p>
    {!!details?.submissions.length && <section aria-label="Your submissions">
      <a href="/history?tab=submissions">My submissions</a>
      <ul>{details.submissions.map((submission) => <li key={submission.id}>{submission.summary} · {submission.status}</li>)}</ul>
    </section>}
    {!family && !draft && details?.token && <form onSubmit={(event) => {
      event.preventDefault();
      if (!status || !details.token) return;
      setBusy(true);
      void savePersonStatus(id, details.token, status, reveal, statusSource).then(async (result) => {
        if (!result.ok) { setMessage(result.error); return; }
        setDetails(await personDetails(id));
        setStatus(null);
        setStatusSource('');
        setReveal(false);
        setMessage('Saved.');
        router.refresh();
      }).catch(() => setMessage('The change could not be saved.')).finally(() => setBusy(false));
    }}>
      <label>Living status <select value={status ?? details.personStatus ?? 'not-sure'} onChange={(event) => {
        setStatus(event.target.value as Details['personStatus']); setReveal(false);
      }}>
        <option value="not-sure">Not sure</option><option value="living">Living</option><option value="deceased">Deceased</option>
      </select></label>
      {status === 'deceased' && <label>
        <input type="checkbox" checked={reveal} onChange={(event) => setReveal(event.target.checked)} />
        Confirm that this may make the person’s details visible to view-only members
      </label>}
      {status && status !== details.personStatus && <>
        <InformationSourceField value={statusSource} onChange={setStatusSource} />
        <button disabled={busy}>Save living status</button>
      </>}
    </form>}
    {details && <ul>{details.rows.map((row) => <li key={row.index} dir="auto">
      {row.label}{row.value && ' · ' + row.value}{row.date && ' · ' + row.date}{row.place && ' · ' + row.place}
      {!!row.citations.length && <ul aria-label="Citations">{row.citations.map((citation, index) =>
        <li key={index}>{citation.title}{citation.page && ' · ' + citation.page}{citation.quote && <blockquote>{citation.quote}</blockquote>}</li>)}</ul>}
      {row.editable && <button type="button" onClick={() => change(row)}>Edit {row.label}</button>}
      {!draft && details.token && <FactActions person={id} family={family} row={row} token={details.token}
        sources={details.sources} canPrefer={details.rows.some((other) => other.tag === row.tag && other.index < row.index)}
        onSaved={() => {
          void personDetails(id, family).then(setDetails).catch(() => setMessage('Reload to see the saved details.'));
          router.refresh();
        }} />}
    </li>)}</ul>}
    {details?.token && !draft && <div className="editor-buttons">
      {!family && ['NAME', 'NOTE'].map((tag) => {
        const label = ({ MARR: 'marriage', DIV: 'divorce', ENGA: 'engagement', NAME: 'name', BIRT: 'birth', DEAT: 'death', BURI: 'burial', CREM: 'cremation', NOTE: 'note' } as Record<string, string>)[tag];
        return <button type="button" key={tag} onClick={() => change({ index: -1, tag, label, value: '', date: '', place: '', editable: true, classification: undefined, nameParts: {}, citations: [], subordinateCount: 0 })}>Add {label}</button>;
      })}
      <label data-tour={family ? undefined : 'add-fact'}>Add a fact <select value="" onChange={(event) => {
        const tag = event.target.value;
        if (tag === 'SEX' && !family) {
          const existing = details.rows.find((row) => row.tag === 'SEX');
          change(existing ?? { index: -1, tag, label: 'Sex', value: 'U', date: '', place: '', editable: true,
            classification: undefined, nameParts: {}, citations: [], subordinateCount: 0 });
          return;
        }
        const fact = availableFacts(!!family).find(([code]) => code === tag);
        if (fact) change({ index: -1, tag: fact[0], label: fact[1], value: '', date: '', place: '', editable: true, classification: undefined, nameParts: {}, citations: [], subordinateCount: 0 });
      }}><option value="">Choose a fact</option>
        {!family && <option value="SEX">Sex</option>}
        {availableFacts(!!family).map(([tag, label]) => <option key={tag} value={tag}>{label}</option>)}
      </select></label>
    </div>}
    {draft && <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {draft.tag === 'SEX' ? <label>Sex <select value={isSexCode(draft.value) ? draft.value : 'U'} onChange={(event) => edit({ ...draft, value: event.target.value })}>
        <SexOptions />
      </select></label> : text ? <label>{draft.label}
        <textarea required value={draft.value} onChange={(event) => edit({ ...draft, value: event.target.value })} />
      </label> : <>
        {factPayload(draft.tag) !== 'event' && <label>{draft.label} <input required value={draft.value}
          onChange={(event) => edit({ ...draft, value: event.target.value })} /></label>}
        {(['EVEN', 'FACT'].includes(draft.tag) || draft.classification) && <label>Classification
          <input required value={draft.classification ?? ''} onChange={(event) => edit({ ...draft, classification: event.target.value })} />
        </label>}
        <label>Date <input value={draft.date} onChange={(event) => edit({ ...draft, date: event.target.value })} /></label>
        <label>Place <input value={draft.place} onChange={(event) => edit({ ...draft, place: event.target.value })} /></label>
      </>}
      {['DEAT', 'BURI', 'CREM'].includes(draft.tag) && <label>
        <input type="checkbox" checked={reveal} onChange={(event) => setReveal(event.target.checked)} />
        Confirm that this may make the person’s details visible to view-only members
      </label>}
      <InformationSourceField value={source} onChange={setSource} />
    <label>Note for owner (optional) <input maxLength={400} value={proposalNote} onChange={(event) => setProposalNote(event.target.value)} /></label>
      {conflict ? <fieldset>
        <legend>Compare saved and proposed values</legend>
        {conflict.fields.map((field) => <dl key={field.path.join('/')}>
          <dt>{field.path.join(' / ')} when opened</dt><dd dir="auto">{String(field.initial ?? 'None')}</dd>
          <dt>Currently saved</dt><dd dir="auto">{String(field.current ?? 'None')}</dd>
          <dt>Your change</dt><dd dir="auto">{String(field.proposed ?? 'None')}</dd>
        </dl>)}
        <button type="button" disabled={busy} onClick={() => void save(conflict.token)}>Use my changes</button>
        <button type="button" disabled={busy} onClick={() => void personDetails(id, family).then((fresh) => {
          setDetails(fresh); edit(null); setMessage('Kept the saved values.');
        }).catch(() => setMessage('The current values could not be loaded.'))}>Keep saved values</button>
      </fieldset> : <button disabled={busy}>Save</button>}
      <button type="button" disabled={busy} onClick={() => edit(null)}>Cancel</button>
    </form>}
  </section>;
}

export function AddPerson({ tree, anchor, version, relationship, onSaved }: {
  tree?: Tree; anchor?: string; version: number; relationship?: Relationship; onSaved?: (id: string) => void;
}) {
  const router = useRouter();
  const attempt = useRef<{ content: string; id: string } | null>(null);
  const [relation, setRelation] = useState<Relationship>(relationship ?? 'sibling');
  const [name, setName] = useState('');
  const [source, setSource] = useState('');
  const [proposalNote, setProposalNote] = useState('');
  const [sex, setSex] = useState<SexCode>('U');
  const [family, setFamily] = useState('');
  const [excludedSiblings, setExcludedSiblings] = useState<string[]>([]);
  const [parentLink, setParentLink] = useState<ParentLink | ''>('');
  const [marriage, setMarriage] = useState<'married' | 'not-married' | 'not-stated'>('married');
  const [existing, setExisting] = useState('');
  const [repeated, setRepeated] = useState<{ another: boolean } | null>(null);   // the save that found the name taken
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const choices = tree && anchor ? [...tree.families.values()].filter((entry) =>
    relation === 'parent' || relation === 'sibling'
      ? entry.children.some((child) => child.personId === anchor)
      : entry.partners.includes(anchor)) : [];
  const parentFamily = relation === 'parent' ? choices.find((item) => item.id === family) ??
    (choices.length === 1 ? choices[0] : undefined) : undefined;

  async function save(another: boolean, separatePerson = false) {
    setBusy(true);
    setMessage('');
    setRepeated(null);
    try {
      const input = { anchor, relation, name, sex: !existing && sex !== 'U' ? sex : undefined, existing: existing || undefined,
        family: family && family !== 'unknown' ? family : undefined,
        otherParentUnknown: family === 'unknown',
        childrenToInclude: parentFamily?.children.filter((child) => !excludedSiblings.includes(child.personId)).map((child) => child.personId),
        parentLink: parentLink || undefined, marriage, separatePerson, informationSource: source || undefined, proposalNote: proposalNote || undefined };
      const content = JSON.stringify(input);
      if (attempt.current?.content !== content) attempt.current = { content, id: crypto.randomUUID() };
      const result = await saveRelative({ ...input, requestId: attempt.current.id }, version);
      if (!result.ok) {
        setMessage(result.error);
        if (result.error.startsWith('A person already uses')) setRepeated({ another });
        if (result.proposalId) {
          setName('');
          setExisting('');
          router.refresh();
        }
        return;
      }
      attempt.current = null;
      setName('');
      setSource('');
      setProposalNote('');
      setSex('U');
      setExisting('');
      setMessage('Saved.');
      if (!another) onSaved?.(result.value);
      router.refresh();
    } catch { setMessage('The person could not be saved.'); }
    finally { setBusy(false); }
  }

  return <form className="editor-fields" onSubmit={(event) => { event.preventDefault(); void save(false); }}>
    {anchor && <label>Relationship <select value={relation} onChange={(event) => {
      setRelation(event.target.value as Relationship);
      setFamily('');
      setExcludedSiblings([]);
      setParentLink('');
    }}><option value="sibling">Sibling</option><option value="parent">Parent</option><option value="spouse">Spouse</option><option value="child">Child</option></select></label>}
    {choices.length > 0 && <label>Family <select value={family} onChange={(event) => { setFamily(event.target.value); setExcludedSiblings([]); }}>
      <option value="">{relation === 'spouse' ? 'New family' : choices.length === 1 ? 'Use existing family' : 'Choose a family'}</option>
      {relation === 'child' && <option value="unknown">Other parent not known yet</option>}
      {choices.map((entry) => <option value={entry.id} key={entry.id}>
        {entry.partners.map((id) => tree?.people.get(id)?.name).join(' and ') || 'Parents unknown'}
        {' · '}{entry.children.length} children
      </option>)}
    </select></label>}
    {parentFamily && parentFamily.children.length > 1 && <fieldset>
      <legend>Children who share this parent</legend>
      {parentFamily.children.map((child) => <label key={child.personId} dir="auto">
        <input type="checkbox" disabled={child.personId === anchor} checked={!excludedSiblings.includes(child.personId)}
          onChange={(event) => setExcludedSiblings((previous) => event.target.checked ?
            previous.filter((id) => id !== child.personId) : [...previous, child.personId])} />
        {tree?.people.get(child.personId)?.name ?? 'Unknown'}
      </label>)}
      {!!excludedSiblings.length && <p>The unchecked children will keep their original family and parents.</p>}
    </fieldset>}
    {anchor && (relation === 'child' || relation === 'sibling' || (relation === 'parent' && choices.length === 0)) &&
      <label>Parent relationship <select value={parentLink} onChange={(event) => setParentLink(event.target.value as ParentLink | '')}>
        <option value="">{relation === 'sibling' ? 'Same as selected person' : 'Use default'}</option>
        {PARENT_LINKS.map((link) => <option value={link} key={link}>{PARENT_LINK_LABELS[link]}</option>)}
      </select></label>}
    {anchor && relation === 'spouse' && <label>Couple status <select value={marriage}
      onChange={(event) => setMarriage(event.target.value as typeof marriage)}>
      <option value="married">Married</option><option value="not-married">Not married</option><option value="not-stated">Not stated</option>
    </select></label>}
    {existing ? <p>Link {tree?.people.get(existing)?.name} <button type="button" onClick={() => setExisting('')}>Clear</button></p> :
      <>
        <label>Name <input required maxLength={200} value={name} onChange={(event) => { setName(event.target.value); if (repeated) { setRepeated(null); setMessage(''); } }} /></label>
        <label>Sex <select value={sex} onChange={(event) => {
          if (isSexCode(event.target.value)) setSex(event.target.value);
        }}><SexOptions /></select></label>
      </>}
    {anchor && <PersonSearch onSelect={(id) => { setExisting(id); setRepeated(null); setMessage(''); }} />}
    <InformationSourceField value={source} onChange={setSource} />
    <label>Note for owner (optional) <input maxLength={400} value={proposalNote} onChange={(event) => setProposalNote(event.target.value)} /></label>
    <div><button disabled={busy}>Save</button>
      {anchor && <button type="button" disabled={busy || (!name.trim() && !existing)} onClick={() => void save(true)}>Save and add another</button>}
    </div>
    <p role="status">{message}</p>
    {repeated && <button type="button" className="compact" disabled={busy} onClick={() => void save(repeated.another, true)}>Save as a new person</button>}
  </form>;
}
