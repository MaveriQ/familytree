export type Role = 'owner' | 'editor' | 'viewer';
export interface Member { id: string; name: string; role: Role }
