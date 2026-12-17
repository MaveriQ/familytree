'use client';

import { useRef, useState, useTransition } from 'react';
import { confirmImport, discardImport, reviewWith } from '@/app/import/actions';
import type { Choice, Decisions, Detail, Review } from '@/import/review';

const WORDS: Record<Choice, string> = { add: 'Add', skip: 'Skip', both: 'Keep both', replace: "Use the file's" };
const DEATH = 'Recorded as deceased in this file. Accepting this shows their details to view-only members.';

export default function ImportReview({ id, fileName, initial, initialBased, notice }: {
  id: number; fileName: string; initial: Review; initialBased: number; notice: string | null;
}) {
  const [review, setReview] = useState(initial);
  const [based, setBased] = useState(initialBased);
  const [matches, setMatches] = useState<Record<string, string>>({});
  const [choices, setChoices] = useState<Record<string, { choice: Choice; target: string }>>({});
  const [married, setMarried] = useState<Set<string>>(new Set());
  const [changing, setChanging] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(notice);
  const [pending, start] = useTransition();
  const latest = useRef(0);

  const answer = (incomingId: string, value: string) => {
    const next = { ...matches, [incomingId]: value };
    setMatches(next);
    // Leaving a candidate forgets the answers that disclose someone's death (a fresh yes is needed for the next one);
    // answers about anything else stay, and their keys name the person they are about.
    setChoices((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !review.details.some((d) => d.key === k && d.kind === 'death'))));
    const mine = ++latest.current;
    start(async () => {
      const r = await reviewWith(id, next);
      if (mine !== latest.current) return;          // a newer answer is already on its way: this one is out of date
      if ('error' in r) setError(r.error);
      else {
        setReview(r.review); setBased(r.based); setError(null);
        const live = new Set(r.review.unmarried.map((u) => u.key));
        setMarried((m) => new Set([...m].filter((k) => live.has(k))));      // a tick for a couple whose partner changed no longer counts
      }
    });
  };
  // An answer belongs to the person it was given about: if the match changes, it no longer counts and must be given again.
  const choiceOf = (d: Detail): Choice | null => { const c = choices[d.key]; return c && c.target === d.target ? c.choice : d.suggested; };
  const unanswered = review.questions.some((q) => (matches[q.incomingId] ?? q.answer) === null);
  const undecided = review.details.some((d) => choiceOf(d) === null);
  const clash = review.problems.some((p) => /matched to/.test(p.message));
  const ready = !pending && !unanswered && !undecided && !clash;

  const decisions = (): Decisions => ({
    matches,
    details: Object.fromEntries(review.details.map((d) => [d.key, choiceOf(d) as Choice])),
    markMarried: [...married],
  });
  const apply = () => start(async () => {
    const r = await confirmImport(id, decisions(), based);   // redirects when it works
    if (r?.error) setError(r.error);
  });

  return (
    <div className="review">
      {error && <p role="alert" className="error" dir="auto">{error}</p>}
      {review.nothingNew && (
        <div role="status">
          <p><strong>Nothing in this file is new.</strong></p>
          <p>{review.ignoredChangeDates > 0 && `${review.ignoredChangeDates} change dates from the other program were left out. `}Everyone and everything in {fileName} is already in the tree. If two of the people below are really different, change the match.</p>
        </div>
      )}

      {(review.questions.length > 0 || review.autoMatches.length > 0) && (
        <section>
          <h3>Is this the same person?</h3>
          {review.questions.map((q) => (
            <fieldset key={q.incomingId} data-testid="question">
              <legend dir="auto"><strong>{q.name}</strong> {q.context && <span className="ctx">({q.context})</span>}</legend>
              {q.candidates.map((c) => (
                <label key={c.personId}>
                  <input type="radio" name={`q-${q.incomingId}`} checked={(matches[q.incomingId] ?? q.answer) === c.personId} onChange={() => answer(q.incomingId, c.personId)} />
                  <span dir="auto">Same person as {c.name}{c.context && `, ${c.context}`}</span>
                  {q.likely === c.personId && <em className="likely"> likely{c.why.length ? ` (${c.why.join(', ')})` : ''}</em>}
                </label>
              ))}
              <label>
                <input type="radio" name={`q-${q.incomingId}`} checked={(matches[q.incomingId] ?? q.answer) === 'new'} onChange={() => answer(q.incomingId, 'new')} />
                A new person
              </label>
            </fieldset>
          ))}
          {review.autoMatches.length > 0 && (
            <details open={review.nothingNew}>
              <summary>Matched by name ({review.autoMatches.length})</summary>
              <ul className="plain">
                {review.autoMatches.map((m) => (
                  <li key={m.incomingId}>
                    <span dir="auto">{m.name} is {m.existingName}{m.context && `, ${m.context}`}</span>{' '}
                    {m.choice === 'new' && <em>(changed: a new person)</em>}{' '}
                    <button type="button" className="link" onClick={() => setChanging((s) => new Set(s).add(m.incomingId))}>Change</button>
                    {changing.has(m.incomingId) && (
                      <span className="inline">
                        <label><input type="radio" name={`a-${m.incomingId}`} checked={(matches[m.incomingId] ?? m.choice) === m.existingId} onChange={() => answer(m.incomingId, m.existingId)} /> Same person</label>
                        <label><input type="radio" name={`a-${m.incomingId}`} checked={(matches[m.incomingId] ?? m.choice) === 'new'} onChange={() => answer(m.incomingId, 'new')} /> A new person</label>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {review.details.length > 0 && (
        <section>
          <h3>New details for people already in the tree</h3>
          <table>
            <thead><tr><th>Who</th><th>What</th><th>In the tree</th><th>In the file</th><th>What to do</th></tr></thead>
            <tbody>
              {review.details.map((d) => (
                <tr key={d.key} data-testid="detail">
                  <td dir="auto">{d.ownerName}</td>
                  <td>{d.label}{d.kind === 'death' && <p className="warn">{DEATH}</p>}{d.label === 'Name' && d.kind === 'conflict' && <p className="note">“Keep both” adds the file’s whole name as another name. “Use the file’s” changes only the parts that differ.</p>}</td>
                  <td dir="auto">{d.existing ?? '—'}</td>
                  <td dir="auto">{d.incoming}</td>
                  <td>
                    {d.choices.map((c) => (
                      <label key={c} className="choice">
                        <input type="radio" name={`d-${d.key}`} checked={choiceOf(d) === c} onChange={() => setChoices((s) => ({ ...s, [d.key]: { choice: c, target: d.target } }))} />
                        {WORDS[c]}
                      </label>
                    ))}
                    {d.suggested === null && choiceOf(d) === null && <small>Choose one</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {review.newPeople.length > 0 && (
        <section>
          <h3>New people</h3>
          <p>These {review.newPeople.length} people will be added.</p>
          <ul className="plain">{review.newPeople.map((p) => <li key={p.incomingId} dir="auto">{p.name}{p.context && ` (${p.context})`}</li>)}</ul>
        </section>
      )}
      {review.newFamilies > 0 && <p>{review.newFamilies} new {review.newFamilies === 1 ? 'family' : 'families'} will be added.</p>}
      {review.unattachedRecords > 0 && <p>{review.unattachedRecords} {review.unattachedRecords === 1 ? 'note or source' : 'notes or sources'} with nothing attached will be added.</p>}

      {review.unmarried.length > 0 && (
        <section>
          <h3>Marriages</h3>
          <p>This file has {review.unmarried.length} {review.unmarried.length === 1 ? 'couple' : 'couples'} with no marriage recorded. Tick the ones you know were married.</p>
          <p>
            <button type="button" className="link" onClick={() => setMarried(new Set(review.unmarried.map((u) => u.key)))}>Mark all</button>{' '}
            <button type="button" className="link" onClick={() => setMarried(new Set())}>None</button>
          </p>
          <ul className="plain">
            {review.unmarried.map((u) => (
              <li key={u.key}>
                <label>
                  <input type="checkbox" checked={married.has(u.key)}
                    onChange={(e) => setMarried((s) => { const n = new Set(s); if (e.target.checked) n.add(u.key); else n.delete(u.key); return n; })} />
                  <span dir="auto"> {u.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}

      {review.ignoredChangeDates > 0 && <p className="note">{review.ignoredChangeDates} change dates from the other program were left out for people already in the tree.</p>}
      {review.problems.length > 0 && (
        <section>
          <h3>Things to check in this file</h3>
          <ul>{review.problems.map((p, i) => <li key={i} dir="auto">{p.message}</li>)}</ul>
        </section>
      )}

      <p className="actions">
        {!review.nothingNew && <button type="button" className="primary" disabled={!ready} onClick={apply}>Apply import</button>}{' '}
        <button type="button" className="link" disabled={pending} onClick={() => start(() => discardImport(id))}>{review.nothingNew ? 'Done' : 'Discard'}</button>
      </p>
    </div>
  );
}
