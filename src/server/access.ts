import type { Tree } from '@/domain/types';

export type Role = 'owner' | 'editor' | 'viewer';
export const isRole = (x: unknown): x is Role => x === 'owner' || x === 'editor' || x === 'viewer';
/** `revision` is the membership revision the request began under (server-only). When present, a write is refused if it has moved on since. */
export interface Member { id: string; name: string; role: Role; revision?: number }
/** How a role reads in a sentence. */
export const roleWord = (r: Role): string => (r === 'owner' ? 'owner' : r === 'editor' ? 'editor' : 'view-only member');
export const roleWithArticle = (r: Role): string => (r === 'viewer' ? 'a view-only member' : `${r === 'owner' || r === 'editor' ? 'an' : 'a'} ${r}`);
export type Action = 'read' | 'edit' | 'import' | 'export-without-living' | 'export-everything'
  | 'history' | 'originals' | 'merge' | 'members' | 'photos';
export const ALL_ACTIONS: Action[] = ['read', 'edit', 'import', 'export-without-living', 'export-everything', 'history', 'originals', 'merge', 'members', 'photos'];

/** `none` is never returned yet: it is where "this member can only reach part of the tree" will go. */
export type Visibility = 'full' | 'public' | 'basic' | 'none';
export interface Access {
  member: Member;
  can(action: Action, personId?: string): boolean;
  see(personId: string): Visibility;
}

const OWNER_ONLY: Action[] = ['import', 'export-without-living', 'export-everything', 'originals', 'merge', 'members'];
const VIEWER: Action[] = ['read'];

/**
 * The one permission check. Every read, edit, export and photo request is decided here,
 * from the member and, later, the person concerned. `personId` is accepted and ignored for now.
 */
export function accessFor(member: Member, tree: Tree): Access {
  return {
    member,
    can(action) {
      if (member.role === 'owner') return true;
      if (member.role === 'editor') return !OWNER_ONLY.includes(action);
      return VIEWER.includes(action);
    },
    see(personId) {
      if (member.role !== 'viewer') return 'full';
      return tree.people.get(personId)?.living === 'deceased' ? 'public' : 'basic';
    },
  };
}
