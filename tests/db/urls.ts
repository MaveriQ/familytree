const base = () => new URL(process.env.DATABASE_URL ?? 'postgres://familytree:familytree@127.0.0.1:5433/familytree');
export const urlFor = (name: string) => { const u = base(); u.pathname = `/${name}`; return u.toString(); };
export const adminUrl = () => urlFor('postgres');
export const templateUrl = () => urlFor('familytree_test_template');
