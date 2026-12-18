export const NAME_PARTS = {
  GIVN: 'Given name', SURN: 'Surname', SPFX: 'Surname prefix',
  NPFX: 'Name prefix', NSFX: 'Name suffix', NICK: 'Nickname',
} as const;

export type FactOperation =
  | { kind: 'prefer' }
  | { kind: 'remove'; confirmed: true }
  | { kind: 'name-parts'; fields: Partial<Record<keyof typeof NAME_PARTS, string>> }
  | { kind: 'cite'; sourceId?: string; title?: string; author?: string; publication?: string; page?: string; quote?: string };
