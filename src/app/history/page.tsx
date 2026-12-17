import { connection } from 'next/server';
import { listHistory } from '@/server/dal/history';
import { asMember } from '@/server/dal/session';
import Shell from '@/ui/Shell';

export default async function Page() {
  await connection();
  return (
    <Shell current="history" title="History">
      {async () => {
        const rows = await asMember((d, m) => listHistory(d, m));
        if (rows.length === 0) return <p>Nothing has been changed yet.</p>;
        return (
          <table>
            <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.actionId}>
                  <td>{r.at.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td dir="auto">{r.memberName}</td><td dir="auto">{r.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      }}
    </Shell>
  );
}
