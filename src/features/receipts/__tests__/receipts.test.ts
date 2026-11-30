import { LIMITS } from '@/lib/limits';
import { addMessage, isReceiptPath, ORPHAN_AGE_MS, orphans, photoPath, roomFor, thumbPath } from '../paths';
import { clampOffset, fitSize, swipeStep, zoomOffset } from '../zoom';

const ID = '2f1c0b5e-1111-4222-8333-444455556666';
describe('paths', () => {
  test('own paths are accepted', () => { expect(isReceiptPath(photoPath(ID))).toBe(true); expect(isReceiptPath(thumbPath(ID))).toBe(true); });
  test.each(['', 'receipts/', 'receipts', '/receipts/a.jpg', 'receipts/../ledger.db', 'receipts/a/b.jpg', 'receipts/..', 'receipts/.hidden', 'SQLite/ledger.db', 'receipts/a%2fb', 'file:///receipts/a.jpg', 'receipts/a..b', 'receipts/a.jpg\n'])('refuses %j', (p) => {
    expect(isReceiptPath(p)).toBe(false);
  });
  test('photo and thumbnail never share a file', () => expect(photoPath(ID)).not.toBe(thumbPath(ID)));
});
test('orphans: only old, unused, real receipt files', () => {
  const now = 1e12, old = now - ORPHAN_AGE_MS - 1;
  const files = [{ path: 'receipts/used.jpg', modifiedAt: old }, { path: 'receipts/old.jpg', modifiedAt: old }, { path: 'receipts/new.jpg', modifiedAt: now - 1000 },
    { path: 'receipts/unknown.jpg', modifiedAt: null }, { path: 'other/x.jpg', modifiedAt: old }, { path: 'receipts/edge.jpg', modifiedAt: now - ORPHAN_AGE_MS }];
  expect(orphans(files, new Set(['receipts/used.jpg']), now)).toEqual(['receipts/old.jpg']);
});
test('room', () => { expect(roomFor(0)).toBe(LIMITS.attachmentsPerEntry); expect(roomFor(LIMITS.attachmentsPerEntry)).toBe(0); expect(roomFor(99)).toBe(0); });
test('messages say exactly what happened', () => {
  expect(addMessage({ added: 0, failures: [], full: false })).toBeNull();
  expect(addMessage({ added: 1, failures: [], full: false })).toEqual({ tone: 'success', message: '1 photo added.' });
  expect(addMessage({ added: 3, failures: [], full: false })?.message).toBe('3 photos added.');
  expect(addMessage({ added: 2, failures: ['[X] bad'], full: false })).toEqual({ tone: 'error', message: '2 photos added, 1 not added. [X] bad' });
  expect(addMessage({ added: 0, failures: ['[X] bad'], full: false })?.message).toBe('1 photo not added. [X] bad');
  expect(addMessage({ added: 0, failures: [], full: true })).toEqual({ tone: 'info', message: `An entry can have at most ${LIMITS.attachmentsPerEntry} photos.` });
});
describe('zoom', () => {
  test('fit', () => { expect(fitSize(1000, 500, 300, 300)).toEqual({ w: 300, h: 150 }); expect(fitSize(0, 0, 300, 400)).toEqual({ w: 300, h: 400 }); });
  test('offset cannot leave the photo', () => { expect(clampOffset(500, 300, 300, 2)).toBe(150); expect(clampOffset(-500, 300, 300, 2)).toBe(-150); expect(Math.abs(clampOffset(40, 150, 300, 1.5))).toBe(0); });
  test('the point under the fingers stays put', () => {
    const before = (80 - 10) / 2, offset = zoomOffset(10, 80, 2, 5);
    expect((80 - offset) / 5).toBeCloseTo(before);
    expect(zoomOffset(7, 80, 0, 2)).toBe(7);
  });
  test('swipe', () => { expect(swipeStep(-100, 0, 300)).toBe(1); expect(swipeStep(100, 0, 300)).toBe(-1); expect(swipeStep(-40, -900, 300)).toBe(1); expect(swipeStep(-10, -900, 300)).toBe(0); expect(swipeStep(20, 10, 300)).toBe(0); });
});
