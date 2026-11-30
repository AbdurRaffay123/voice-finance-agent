import { rateForm, rateSentence } from '../rateForm';

test('rate form: plain messages, no default currency, canonical rate', () => {
  expect(rateForm({ from: null, to: 'PKR', text: '' })).toEqual({ ok: false, fromError: 'Choose a currency.', rateError: 'Type the rate.' });
  expect(rateForm({ from: 'PKR', to: 'PKR', text: '1' })).toMatchObject({ ok: false, fromError: expect.stringContaining('already your main currency') });
  for (const t of ['0', '-1', 'abc', '1e5']) expect(rateForm({ from: 'USD', to: 'PKR', text: t })).toMatchObject({ ok: false, rateError: expect.stringContaining('above zero') });
  expect(rateForm({ from: 'USD', to: 'PKR', text: '0278.50' })).toEqual({ ok: true, from: 'USD', rateDecimal: '278.5' });
  expect(rateSentence('USD', 'PKR', '278.5')).toBe('1 USD = 278.5 PKR');
});
