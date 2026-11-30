import { LibError } from '@/lib/currency';
import type { LearnedTerm } from '@/types/parser';
import { allPages, pageLimit, slot, toPage, type Page, type SqlDb } from '../sqldb';
import { type NewLearned, valid, zLearned, zStamp } from '../validate';

export interface LearnedRow extends LearnedTerm { id: string; targetName: string; createdAt: number }
export interface LearnedCursor { term: string; id: string }
export const normalTerm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** The latest correction wins for a term. The same id edits its row. Returns the id of the stored row. */
export async function upsert(db: SqlDb, input: NewLearned, now: number): Promise<string> {
  const l = valid(zLearned, { ...input, term: normalTerm(input.term) }, 'Learned word');
  valid(zStamp, now, 'now');
  const cat = l.kind === 'category' ? l.targetId : null, person = l.kind === 'person' ? l.targetId : null;
  return db.tx(async (t) => {
    const row = await slot(t, 'learned_terms', l.id, { term: l.term, kind: l.kind }, () => new LibError('LEARNED_TAKEN', 'This word is already learned.'));
    if (row === null) await t.run('insert into learned_terms (term, kind, category_id, person_id, created_at, id) values (?,?,?,?,?,?)', [l.term, l.kind, cat, person, now, l.id]);
    else await t.run('update learned_terms set term=?, kind=?, category_id=?, person_id=? where id=?', [l.term, l.kind, cat, person, row]);
    return row ?? l.id;
  });
}
export async function list(db: SqlDb, after: LearnedCursor | null, limit: number): Promise<Page<LearnedRow, LearnedCursor>> {
  const rows = await db.all<Omit<LearnedRow, 'targetId' | 'targetName'> & { targetId: string | null; targetName: string | null }>(
    `select l.id, l.term, l.kind, coalesce(l.category_id, l.person_id) as targetId, coalesce(c.name, p.name) as targetName, l.created_at as createdAt
     from learned_terms l left join categories c on c.id = l.category_id left join people p on p.id = l.person_id
     where (? = 0 or (l.term, l.id) > (?, ?)) order by l.term, l.id limit ?`, [after ? 1 : 0, after?.term ?? null, after?.id ?? null, pageLimit(limit) + 1]);
  const full = rows.map((r) => {
    if (r.targetId === null || r.targetName === null) throw new LibError('LEARNED_NO_TARGET', `Learned word ${r.id} points at nothing.`);
    return { ...r, targetId: r.targetId, targetName: r.targetName };
  });
  return toPage(full, limit, (r) => ({ term: r.term, id: r.id }));
}
/** For the parser. */
export async function refs(db: SqlDb): Promise<LearnedTerm[]> {
  const all = await allPages((after: LearnedCursor | null) => list(db, after, 200));
  return all.map(({ term, kind, targetId }) => ({ term, kind, targetId }));
}
export async function remove(db: SqlDb, id: string): Promise<boolean> {
  return (await db.run('delete from learned_terms where id = ?', [id])).changes === 1;
}
