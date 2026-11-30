/** Words list used for nicknames and voice keywords. */
export interface TagLimits { max: number; each: number; /** e.g. "nickname" or "word". */ what: string; lower?: boolean }
const clean = (s: string, lower: boolean) => { const t = s.trim().replace(/\s+/g, ' '); return lower ? t.toLocaleLowerCase('en') : t; };
const key = (s: string) => s.toLocaleLowerCase('en');

/** Adds one or several (comma or line separated). On a problem nothing is added and the text stays for the user to fix. */
export function addTags(list: readonly string[], text: string, l: TagLimits): { list: string[]; error: string | null } {
  const parts = text.split(/[,،;\n]/).map((s) => clean(s, l.lower ?? false)).filter(Boolean);
  const out = [...list], have = new Set(list.map(key));
  for (const p of parts) {
    if (p.length > l.each) return { list: [...list], error: `A ${l.what} can have at most ${l.each} characters.` };
    if (have.has(key(p))) continue;
    out.push(p);
    have.add(key(p));
  }
  if (out.length > l.max) return { list: [...list], error: `At most ${l.max} are allowed. There is room for ${Math.max(0, l.max - list.length)} more.` };
  return { list: out, error: null };
}
export const removeTag = (list: readonly string[], tag: string): string[] => list.filter((t) => t !== tag);
