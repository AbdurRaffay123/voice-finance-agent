import { LibError } from './currency';

/** UUID v4. Pass a cryptographic source, e.g. expo-crypto getRandomBytes. */
export function newId(randomBytes: (n: number) => Uint8Array): string {
  const src = randomBytes(16);
  if (src.length !== 16) throw new LibError('ID_RANDOM', `Expected 16 random bytes, got ${src.length}.`);
  const b = Uint8Array.from(src);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
