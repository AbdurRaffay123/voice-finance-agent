import { z } from 'zod';
import type { Person } from '@/db/queries/people';
import { LIMITS } from '@/lib/limits';

export const personSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(LIMITS.personName, `A name can have at most ${LIMITS.personName} characters.`),
  aliases: z.array(z.string()).max(LIMITS.aliasesMax), aliasDraft: z.string().max(LIMITS.alias),
  phone: z.string().trim().max(LIMITS.phone).regex(/^[+\d\s().-]*$/, 'Use only digits, spaces and + ( ) -.'),
  notes: z.string().trim().max(LIMITS.personNotes),
});
export type PersonForm = z.infer<typeof personSchema>;
export const emptyPerson = (name = ''): PersonForm => ({ name, aliases: [], aliasDraft: '', phone: '', notes: '' });
export const fromPerson = (p: Person): PersonForm => ({ name: p.name, aliases: p.aliases, aliasDraft: '', phone: p.phone ?? '', notes: p.notes ?? '' });
/** Spaces are tidied, and a nickname equal to the name is dropped. */
export function toPerson(f: PersonForm): { name: string; aliases: string[]; phone: string | null; notes: string | null } {
  const name = f.name.trim().replace(/\s+/g, ' ');
  return { name, aliases: f.aliases.filter((a) => a.toLocaleLowerCase('en') !== name.toLocaleLowerCase('en')), phone: f.phone.trim() || null, notes: f.notes.trim() || null };
}
/** Two people the voice parser could not tell apart. */
export function nameClash(people: readonly Pick<Person, 'id' | 'name' | 'aliases' | 'archivedAt'>[], selfId: string | null, f: { name: string; aliases: readonly string[] }): string | null {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
  const mine = new Set([f.name, ...f.aliases].map(norm));
  for (const p of people) {
    if (p.id === selfId) continue;
    const hit = [p.name, ...p.aliases].find((n) => mine.has(norm(n)));
    if (hit !== undefined) return `${p.name}${p.archivedAt === null ? '' : ' (archived)'} already uses “${hit}”. Add a surname or another nickname, so the app can tell them apart.`;
  }
  return null;
}
