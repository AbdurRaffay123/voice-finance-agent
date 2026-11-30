import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { ROUTES, TAB_ROUTES } from '../routes';

const APP = join(__dirname, '../../../../app');
const files = (dir: string, base = ''): string[] => readdirSync(join(APP, dir), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (existsSync(join(APP, dir, e.name, '_layout.tsx')) ? [base + e.name] : files(join(dir, e.name), `${base}${e.name}/`))
    : /\.tsx$/.test(e.name) && !/^(_layout|\+)/.test(e.name) ? [base + e.name.replace(/\.tsx$/, '')] : []);

test('every route file is listed, so none is reachable without its guard, and every listed route exists', () => {
  expect(files('').sort()).toEqual([...ROUTES.main, ...ROUTES.voice, ...ROUTES.first].sort());
  expect(files('(tabs)').sort()).toEqual([...TAB_ROUTES].sort());
});
