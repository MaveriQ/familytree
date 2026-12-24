import type { Action } from '@/server/access';

const LINKS: { href: string; label: string; key: string; needs?: Action }[] = [
  { href: '/', label: 'Tree', key: 'tree' },
  { href: '/import', label: 'Import', key: 'import', needs: 'import' },
  { href: '/export', label: 'Export', key: 'export', needs: 'export-without-living' },
  { href: '/living', label: 'Living people', key: 'living', needs: 'edit' },
  { href: '/history', label: 'History', key: 'history', needs: 'history' },
  { href: '/members', label: 'Members', key: 'members', needs: 'members' },
];

/** Shows only what this member may open. Each page checks again where the work is done. */
export default function NavLinks({ can, current, approvals = 0 }: { can: string[]; current: string; approvals?: number }) {
  return (
    <nav className="nav" aria-label="Pages">
      {LINKS.filter((l) => !l.needs || can.includes(l.needs)).map((l) => (
        <a key={l.key} data-tour={`nav-${l.key}`} href={l.href} aria-current={l.key === current ? 'page' : undefined}>{l.label}</a>
      ))}
      {approvals > 0 && <a href="/history?tab=approvals" aria-label={`${approvals} pending approvals`}>{approvals}</a>}
    </nav>
  );
}
