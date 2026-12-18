'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { personDetails, saveDetail, savePersonStatus, saveRelative } from '@/app/editor/actions';
import { availableFacts, factPayload } from '@/edit/facts';
import { PARENT_LINKS, PARENT_LINK_LABELS, type Relationship } from '@/edit/relative';
import type { ParentLink, Tree } from '@/domain/types';
import PersonSearch from './PersonSearch';

type Details = NonNullable<Awaited<ReturnType<typeof personDetails>>>;
type Row = Details['rows'][number];
type Conflict = NonNullable<Extract<Awaited<ReturnType<typeof saveDetail>>, { ok: true }>['value']['conflict']>;

export function DetailPanel({ id, family }: { id: string; family?: string }) {
  const router = useRouter();
  const [details, setDetails] = useState<Details | null>(null);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<Row | null>(null);
  const [conflict, setConflict] = useState<Conflict>();
  function edit(row: Row | null) { setConflict(undefined); setDraft(row); }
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

  function change(row: Row) { edit(row); setReveal(false); setMessage(''); }
  const text = draft && ['NAME', 'SEX', 'NOTE'].includes(draft.tag);
  async function save(resolveToken?: string) {
    if (!draft || !details?.token) return;
    setBusy(true);
    try {
      const result = await saveDetail(id, family, details.token, text
        ? { tag: draft.tag as 'NAME' | 'SEX' | 'NOTE', index: draft.index, value: draft.value }
        : { tag: draft.tag, index: draft.index, date: draft.date, place: draft.place, reveal,
          description: factPayload(draft.tag) !== 'event' && draft.value !== details.rows.find((row) => row.index === draft.index)?.value ? draft.value : undefined,
          classification: draft.classification !== details.rows.find((row) => row.index === draft.index)?.classification ? draft.classification : undefined }, resolveToken);
      if (result.ok && result.value.conflict) {
        setConflict(result.value.conflict);
        setMessage('Someone saved different values while you were editing.');
        return;
      }
      if (!result.ok) { setMessage(result.error); return; }
      setDetails(await personDetails(id, family));
      edit(null);
      setMessage('Saved.');
      router.refresh();
    } catch { setMessage('The change could not be saved.'); }
    finally { setBusy(false); }
  }

  return <section className="editor-fields" aria-label={family ? 'Relationship details' : 'Person details'}>
    <p role="status">{message || (!details ? 'Loading details…' : '')}</p>
    {!family && !draft && details?.token && <form onSubmit={(event) => {
      event.preventDefault();
      if (!status || !details.token) return;
      setBusy(true);
      void savePersonStatus(id, details.token, status, reveal).then(async (result) => {
        if (!result.ok) { setMessage(result.error); return; }
        setDetails(await personDetails(id));
        setStatus(null);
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
      {!!status && status !== details.personStatus && <button disabled={busy}>Save living status</button>}
    </form>}
    {details && <ul>{details.rows.map((row) => <li key={row.index} dir="auto">
      {row.label}{row.value && ' · ' + row.value}{row.date && ' · ' + row.date}{row.place && ' · ' + row.place}
      {row.editable && <button type="button" onClick={() => change(row)}>Edit {row.label}</button>}
    </li>)}</ul>}
    {details?.token && !draft && <div className="editor-buttons">
      {!family && ['NAME', 'NOTE'].map((tag) => {
        const label = ({ MARR: 'marriage', DIV: 'divorce', ENGA: 'engagement', NAME: 'name', BIRT: 'birth', DEAT: 'death', BURI: 'burial', CREM: 'cremation', NOTE: 'note' } as Record<string, string>)[tag];
        return <button type="button" key={tag} onClick={() => change({ index: -1, tag, label, value: '', date: '', place: '', editable: true, classification: undefined })}>Add {label}</button>;
      })}
      <label>Add a fact <select value="" onChange={(event) => {
        const fact = availableFacts(!!family).find(([tag]) => tag === event.target.value);
        if (fact) change({ index: -1, tag: fact[0], label: fact[1], value: '', date: '', place: '', editable: true, classification: undefined });
      }}><option value="">Choose a fact</option>
        {availableFacts(!!family).map(([tag, label]) => <option key={tag} value={tag}>{label}</option>)}
      </select></label>
    </div>}
    {draft && <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {draft.tag === 'SEX' ? <label>Sex <select value={draft.value} onChange={(event) => edit({ ...draft, value: event.target.value })}>
        <option value="M">Male</option><option value="F">Female</option><option value="X">Other</option><option value="U">Not known</option>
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
  const [relation, setRelation] = useState<Relationship>(relationship ?? 'sibling');
  const [name, setName] = useState('');
  const [family, setFamily] = useState('');
  const [parentLink, setParentLink] = useState<ParentLink | ''>('');
  const [marriage, setMarriage] = useState<'married' | 'not-married' | 'not-stated'>('married');
  const [existing, setExisting] = useState('');
  const [separatePerson, setSeparatePerson] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const choices = tree && anchor ? [...tree.families.values()].filter((entry) =>
    relation === 'parent' || relation === 'sibling'
      ? entry.children.some((child) => child.personId === anchor)
      : entry.partners.includes(anchor)) : [];

  async function save(another: boolean) {
    setBusy(true);
    setMessage('');
    try {
      const result = await saveRelative({ anchor, relation, name, existing: existing || undefined, family: family && family !== 'unknown' ? family : undefined,
        otherParentUnknown: family === 'unknown', parentLink: parentLink || undefined, marriage, separatePerson }, version);
      if (!result.ok) { setMessage(result.error); return; }
      setName('');
      setExisting('');
      setSeparatePerson(false);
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
      setParentLink('');
    }}><option value="sibling">Sibling</option><option value="parent">Parent</option><option value="spouse">Spouse</option><option value="child">Child</option></select></label>}
    {choices.length > 0 && <label>Family <select value={family} onChange={(event) => setFamily(event.target.value)}>
      <option value="">{relation === 'spouse' ? 'New family' : choices.length === 1 ? 'Use existing family' : 'Choose a family'}</option>
      {relation === 'child' && <option value="unknown">Other parent not known yet</option>}
      {choices.map((entry) => <option value={entry.id} key={entry.id}>
        {entry.partners.map((id) => tree?.people.get(id)?.name).join(' and ') || 'Parents unknown'}
        {' · '}{entry.children.length} children
      </option>)}
    </select></label>}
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
      <label>Name <input required maxLength={200} value={name} onChange={(event) => { setName(event.target.value); setSeparatePerson(false); }} /></label>}
    {message.startsWith('A person already uses') && <label><input type="checkbox" checked={separatePerson} onChange={(event) => setSeparatePerson(event.target.checked)} />Create a different person</label>}
    {anchor && <PersonSearch onSelect={setExisting} />}
    <div><button disabled={busy}>Save</button>
      {anchor && <button type="button" disabled={busy || (!name.trim() && !existing)} onClick={() => void save(true)}>Save and add another</button>}
    </div>
    <p role="status">{message}</p>
  </form>;
}
