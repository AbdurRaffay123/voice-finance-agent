import { gcmOpen, gcmSeal, TAG_LEN, type GcmModule } from '@/features/app/gcm';
import { LibError } from '@/lib/currency';

/** The part of node:crypto (and react-native-quick-crypto, same API) that backups use. */
export interface CryptoModule extends GcmModule {
  randomBytes(n: number): Uint8Array;
  scrypt(password: Uint8Array, salt: Uint8Array, length: number, o: { N: number; r: number; p: number; maxmem: number }, cb: (e: Error | null, key?: Uint8Array) => void): void;
  createHash(alg: 'sha256'): { update(d: Uint8Array): unknown; digest(): Uint8Array };
}
export interface ScryptParams { log2N: number; r: number; p: number }
export interface BackupCrypto {
  random(n: number): Uint8Array;
  deriveKey(password: string, salt: Uint8Array, params: ScryptParams): Promise<Uint8Array>;
  sha256(): { update(d: Uint8Array): void; hex(): string };
  /** ciphertext followed by the 16-byte tag. */
  seal(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array): Uint8Array;
  /** null when the tag does not match: wrong key, or the bytes were changed. */
  open(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Uint8Array | null;
}

export { TAG_LEN };
export const OKM_LEN = 64;
export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
export function fromUtf8(b: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { throw new LibError('BACKUP_CONTENT', 'A text part of the backup is not readable.'); }
}
export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export function makeCrypto(m: CryptoModule): BackupCrypto {
  return {
    random: (n) => Uint8Array.from(m.randomBytes(n)),
    deriveKey: (password, salt, { log2N, r, p }) => new Promise((resolve, reject) => {
      const N = 2 ** log2N;
      // The same letters can be typed as different code points; NFKC makes them one.
      m.scrypt(utf8(password.normalize('NFKC')), salt, OKM_LEN, { N, r, p, maxmem: 256 * N * r }, (e, key) => {
        if (e) reject(new LibError('BACKUP_KDF', `The password could not be prepared: ${e.message}`));
        else if (!key || key.length !== OKM_LEN) reject(new LibError('BACKUP_KDF', 'The password could not be prepared.'));
        else resolve(Uint8Array.from(key));
      });
    }),
    sha256: () => {
      const h = m.createHash('sha256');
      return { update: (d) => { if (d.length > 0) h.update(d); }, hex: () => toHex(h.digest()) };
    },
    seal: (key, nonce, aad, plain) => {
      const out = gcmSeal(m, key, nonce, aad, plain);
      if (out === null) throw new LibError('BACKUP_TAG', 'The phone made a seal of the wrong size. The backup was not created.');
      return out;
    },
    open: (key, nonce, aad, sealed) => gcmOpen(m, key, nonce, aad, sealed),
  };
}
