import { connection } from 'next/server';
import { listHistory } from '@/server/dal/history';
import { asMember } from '@/server/dal/session';
import { canReviewUndo } from '@/server/dal/undo';
import UndoButton from '@/ui/editor/UndoButton';
import { pendingCount, proposalsFor } from '@/server/dal/approvals';
import ProposalDecision from '@/ui/editor/ProposalDecision';
import Shell from '@/ui/Shell';

function display(value: unknown) {
  if (value === undefined || value === null) return 'None';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  await connection();
  return (
    <Shell current="history" title="History">
      {async ({ can }) => asMember(async (d, m) => {
        const count = await pendingCount(d, m);
        const tabs = <nav aria-label="History views">
          <a href="/history" aria-current={!tab ? 'page' : undefined}>History</a>{' '}
          {m.role === 'owner' && <a href="/history?tab=approvals" aria-current={tab === 'approvals' ? 'page' : undefined}>
            Pending approvals ({count})
          </a>}
          {m.role === 'editor' && <a href="/history?tab=submissions" aria-current={tab === 'submissions' ? 'page' : undefined}>My submissions</a>}
        </nav>;
        if (tab === 'approvals' || tab === 'submissions') {
          const proposals = await proposalsFor(d, m, tab === 'approvals');
          return <>{tabs}{proposals.length === 0 ? <p>No proposals to show.</p> : proposals.map((proposal) => (
            <section key={proposal.id}>
              <h3>{proposal.summary}</h3>
              <p>{proposal.author} · {proposal.submitted_at.toLocaleDateString('en-GB')} · {proposal.status}</p>
              {proposal.source && <p>Information source: {proposal.source}</p>}
              {proposal.note && <p>Note: {proposal.note}</p>}
              {proposal.reason && <p>Decision reason: {proposal.reason}</p>}
              {proposal.status === 'stale' && <p>Submit a fresh proposal from the current tree.</p>}
              <table><thead><tr><th>Field</th><th>Before submission</th><th>Proposed</th>{(proposal.status === 'pending' || proposal.status === 'stale') && <th>Current</th>}</tr></thead>
                <tbody>{proposal.fields.map((field) => <tr key={field.path}>
                  <th scope="row">{(JSON.parse(field.path) as string[]).filter((part) => part !== '@items').join(' / ')}</th>
                  <td dir="auto">{display(field.before)}</td><td dir="auto">{display(field.after)}</td>
                  {(proposal.status === 'pending' || proposal.status === 'stale') && <td dir="auto">{display('current' in field ? field.current : field.before)}</td>}
                </tr>)}</tbody>
              </table>
              {tab === 'approvals' && <ProposalDecision id={Number(proposal.id)} />}
            </section>
          ))}</>;
        }
        const rows = await listHistory(d, m);
        if (rows.length === 0) return <>{tabs}<p>Nothing has been changed yet.</p></>;
        return (
          <>{tabs}<table>
            <thead><tr><th>When</th><th>Entered by</th><th>What</th><th>Information source</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.actionId}>
                  <td>{r.at.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td dir="auto">{r.memberName}{r.approvedBy && <small> · Approved by {r.approvedBy}</small>}</td><td dir="auto">{r.summary}
                    {!r.reversedBy && canReviewUndo(r.kind, can.includes('merge')) && <UndoButton id={r.actionId} />}
                    {r.reversedBy && <small>Undone by change {r.reversedBy}</small>}
                  </td>
                  <td dir="auto">{r.informationSource ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table></>
        );
      })}
    </Shell>
  );
}
