import { columnAt, drawValues, labelStep, segmentAt } from '../geometry';

test('donut hits: from the top, clockwise', () => {
  const at = (x: number, y: number) => segmentAt(x, y, 200, 0.6, [25, 25, 50]);
  expect(at(120, 5)).toBe(0); expect(at(195, 95)).toBe(0);
  expect(at(195, 105)).toBe(1); expect(at(105, 195)).toBe(1);
  expect(at(95, 195)).toBe(2); expect(at(5, 100)).toBe(2); expect(at(95, 5)).toBe(2);
  expect(at(100, 100)).toBeNull(); expect(at(0, 0)).toBeNull();
  expect(segmentAt(120, 5, 200, 0.6, [0, 0])).toBeNull();
  expect(segmentAt(120, 5, 200, 0.6, [0, 7])).toBe(1);
});
test('columns', () => {
  expect([columnAt(0, 100, 4), columnAt(25, 100, 4), columnAt(99, 100, 4), columnAt(140, 100, 4), columnAt(-3, 100, 4)]).toEqual([0, 1, 3, 3, 0]);
  expect([columnAt(5, 0, 4), columnAt(5, 100, 0)]).toEqual([null, null]);
});
test('labels never crowd', () => {
  expect([labelStep(296, 7, 42), labelStep(296, 12, 46), labelStep(296, 5, 46), labelStep(0, 5, 46)]).toEqual([1, 2, 1, 1]);
});
test('a lone slice is two halves; zeros are not drawn', () => {
  expect(drawValues([0, 10])).toEqual([{ value: 5, index: 1 }, { value: 5, index: 1 }]);
  expect(drawValues([3, 0, 4])).toEqual([{ value: 3, index: 0 }, { value: 4, index: 2 }]);
  expect(drawValues([])).toEqual([]);
});
