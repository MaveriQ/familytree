'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { cancelInvite, invite, remove, sendAgain, setRole } from '@/app/members/actions';
import type { Role } from '@/server/access';
import type { MemberRow } from '@/server/dal/members';
import InviteeName from './InviteeName';

const ROLES: { value: Role; label: string; help: string }[] = [
  { value: 'owner', label: 'Owner', help: 'Can do everything, including inviting and removing people.' },
  { value: 'editor', label: 'Editor', help: "Can see and change the whole tree, including living relatives' details, photos and history. Can't import or export files." },
  { value: 'viewer', label: 'View-only', help: 'Sees deceased relatives in full. For living relatives, sees only their names and how people are related.' },
];
const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const statusText = (r: MemberRow) => r.status === 'active' ? 'Member'
  : r.status === 'invited' ? `Invited, until ${r.expiresAt ? day(r.expiresAt) : 'further notice'}`
  : r.status === 'expired' ? 'Invitation expired' : r.status === 'removed' ? 'Removed' : 'Cancelled';

export default function MembersPanel({ rows }: { rows: MemberRow[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [result, setResult] = useState<{ message?: string; error?: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [person, setPerson] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setNewRole] = useState<Role>('viewer');
  const onlyOwner = rows.filter((r) => r.role === 'owner' && r.canSignIn).length <= 1;

  const act = (work: () => Promise<{ message: string } | { error: string }>, after?: () => void) => start(async () => {
    let r: { message: string } | { error: string };
    try { r = await work(); } catch { r = { error: 'That did not work. Check your connection and try again.' }; }
    setResult(r); setConfirming(null);
    if ('message' in r) { after?.(); router.refresh(); }
    else if (r.error.startsWith('That person is no longer in the tree')) setPerson(null);
  });

  return (
    <div className="members">
      <form onSubmit={(e) => { e.preventDefault(); act(() => invite(name, email, role, person ?? undefined), () => { setName(''); setPerson(null); setEmail(''); }); }}>
        <h3>Invite someone</h3>
        <InviteeName name={name} person={person} onChange={(n, p, c) => { setName(n); setPerson(p); setChecking(c); }} />
        <p><label>Email address <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label></p>
        <fieldset>
          <legend>What can they do?</legend>
          {ROLES.map((r) => (
            <p key={r.value}>
              <label><input type="radio" name="role" value={r.value} checked={role === r.value} onChange={() => setNewRole(r.value)} aria-describedby={`help-${r.value}`} />{r.label}</label>
              <span id={`help-${r.value}`} className="help"> {r.help}</span>
            </p>
          ))}
        </fieldset>
        <p className="help">Editors are trusted with everything about living family members. Invite anyone who shouldn&apos;t have that as view-only.</p>
        <p><button type="submit" disabled={busy || checking}>Send invitation</button></p>
        {/* Below the button, where someone on a phone is looking. The table's actions report here too, just above the table. */}
        <p role="status">{result?.message}{result?.error && <span role="alert">{result.error}</span>}</p>
      </form>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const open = r.status === 'active' || r.status === 'invited' || r.status === 'expired';
            const protectedOwner = onlyOwner && r.role === 'owner' && r.canSignIn;
            return (
              <tr key={r.id}>
                <td dir="auto">{r.name}{r.isYou ? ' (you)' : ''}</td>
                <td dir="auto">{r.email}</td>
                <td>
                  {open ? (
                    <select aria-label="Role" value={r.role} disabled={busy || (r.isYou && r.role === 'owner' && onlyOwner)} onChange={(e) => act(() => setRole(r.id, e.target.value))}>
                      {ROLES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                    </select>
                  ) : ROLES.find((x) => x.value === r.role)?.label}
                </td>
                <td>{statusText(r)}</td>
                <td>
                  {r.status === 'active' && !protectedOwner && (confirming === r.id ? (
                    <>
                      <button type="button" disabled={busy} onClick={() => act(() => remove(r.id))}>Confirm: remove {r.name}</button>{' '}
                      <button type="button" onClick={() => setConfirming(null)}>Keep</button>
                    </>
                  ) : <button type="button" disabled={busy} onClick={() => setConfirming(r.id)}>Remove</button>)}
                  {(r.status === 'invited' || r.status === 'expired') && (
                    <>
                      <button type="button" disabled={busy} onClick={() => act(() => sendAgain(r.id))}>Send again</button>{' '}
                      <button type="button" disabled={busy} onClick={() => act(() => cancelInvite(r.id))}>Cancel invitation</button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
