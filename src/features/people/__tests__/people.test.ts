import { LIMITS } from '@/lib/limits';
import { zPerson } from '@/db/validate';
import { emptyPerson, nameClash, personSchema, toPerson } from '../personForm';
import { addTags, removeTag } from '../tags';

const L = { max: 3, each: 5, what: 'word', lower: true };
describe('tags', () => {
  test('several at once, tidied, no doubles', () => expect(addTags(['vet'], ' Dog ,  cat   food, VET', { ...L, each: 10 })).toEqual({ list: ['vet', 'dog', 'cat food'], error: null }));
  test('too long or too many changes nothing', () => {
    expect(addTags(['a'], 'abcdef', L)).toEqual({ list: ['a'], error: 'A word can have at most 5 characters.' });
    expect(addTags(['a', 'b'], 'c, d', L).list).toEqual(['a', 'b']);
    expect(addTags(['a', 'b'], 'c, d', L).error).toContain('room for 1 more');
  });
  test('empty text adds nothing', () => expect(addTags(['a'], ' , ', L)).toEqual({ list: ['a'], error: null }));
  test('Urdu comma and remove', () => { expect(addTags([], 'ایک، دو', L).list).toEqual(['ایک', 'دو']); expect(removeTag(['a', 'b'], 'a')).toEqual(['b']); });
});
describe('person form', () => {
  test('limits equal the database limits', () => {
    const ok = (f: Partial<ReturnType<typeof emptyPerson>>) => personSchema.safeParse({ ...emptyPerson('Ali'), ...f }).success;
    expect(ok({ name: 'x'.repeat(LIMITS.personName) })).toBe(true);
    expect(ok({ name: 'x'.repeat(LIMITS.personName + 1) })).toBe(false);
    expect(ok({ name: '   ' })).toBe(false);
    expect(ok({ phone: '1'.repeat(LIMITS.phone) })).toBe(true);
    expect(ok({ phone: '1'.repeat(LIMITS.phone + 1) })).toBe(false);
    expect(ok({ phone: '+92 (300) 123-4567' })).toBe(true);
    expect(ok({ phone: 'call him' })).toBe(false);
    expect(ok({ notes: 'x'.repeat(LIMITS.personNotes + 1) })).toBe(false);
  });
  test('a saved form passes the database check', () => {
    const p = toPerson({ ...emptyPerson('  Ali   Khan '), aliases: ['Bhai', 'ali khan'], phone: ' ', notes: '' });
    expect(p).toEqual({ name: 'Ali Khan', aliases: ['Bhai'], phone: null, notes: null });
    expect(zPerson.safeParse({ id: 'x', ...p }).success).toBe(true);
  });
  test('names the voice parser could not tell apart', () => {
    const all = [{ id: '1', name: 'Ali', aliases: ['Bhai'], archivedAt: null }, { id: '2', name: 'Sara', aliases: [], archivedAt: 5 }];
    expect(nameClash(all, null, { name: 'ali ', aliases: [] })).toContain('Ali already uses “Ali”');
    expect(nameClash(all, null, { name: 'Omar', aliases: ['bhai'] })).toContain('“Bhai”');
    expect(nameClash(all, null, { name: 'sara', aliases: [] })).toContain('Sara (archived)');
    expect(nameClash(all, '1', { name: 'Ali', aliases: ['Bhai'] })).toBeNull();
    expect(nameClash(all, null, { name: 'Ali Khan', aliases: [] })).toBeNull();
  });
});
