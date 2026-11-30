import { parse } from '@/features/parser';
import attack from './attack.json';
import { ATTACK_CTX, attackOk, describeResult, type AttackCase } from './attackScore';

/** Every sentence of the adversarial review (`n` is its defect number), plus the failures found while fixing them (`own`). */
const cases = attack.cases as AttackCase[];
/** Sentences that still fail, kept visible on purpose. A fix removes its line; a regression must never be hidden here. */
const KNOWN_FAILING = new Set<string>([]);

test('reviewed sentences', () => {
  const failed = cases.filter((c) => !KNOWN_FAILING.has(c.text)).flatMap((c) => {
    const r = parse(c.text, ATTACK_CTX);
    return attackOk(r, c.ok) ? [] : [`#${c.n} "${c.text}" want ${c.ok.join('  or  ')}; got ${describeResult(r)}`];
  });
  process.stdout.write(`\nattack list: ${cases.length - failed.length - KNOWN_FAILING.size}/${cases.length}\n`);
  expect(failed).toEqual([]);
});
test('known failures are real sentences and still fail', () => {
  for (const t of KNOWN_FAILING) {
    const c = cases.find((x) => x.text === t);
    expect([t, !!c && !attackOk(parse(t, ATTACK_CTX), c.ok)]).toEqual([t, true]);
  }
});
