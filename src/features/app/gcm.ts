/** AES-256-GCM of node:crypto and react-native-quick-crypto (same API). The one wrapper for recordings and backups. */
export interface GcmModule {
  createCipheriv(alg: 'aes-256-gcm', key: Uint8Array, iv: Uint8Array): { setAAD(b: Uint8Array): unknown; update(d: Uint8Array): Uint8Array; final(): Uint8Array; getAuthTag(): Uint8Array };
  createDecipheriv(alg: 'aes-256-gcm', key: Uint8Array, iv: Uint8Array): { setAAD(b: Uint8Array): unknown; setAuthTag(t: Uint8Array): unknown; update(d: Uint8Array): Uint8Array; final(): Uint8Array };
}
export const TAG_LEN = 16;
function join(parts: readonly Uint8Array[], size: number): Uint8Array | null {
  if (parts.reduce((n, p) => n + p.length, 0) !== size) return null;
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** Ciphertext followed by the 16-byte tag. null when the phone returned the wrong number of bytes: nothing may be stored then. */
export function gcmSeal(m: GcmModule, key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array): Uint8Array | null {
  const c = m.createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(aad);
  const parts = plain.length > 0 ? [c.update(plain)] : [];
  parts.push(c.final());
  const tag = c.getAuthTag();
  return tag.length === TAG_LEN ? join([...parts, tag], plain.length + TAG_LEN) : null;
}
/** null when the tag does not match: wrong key, or the bytes were changed. */
export function gcmOpen(m: GcmModule, key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Uint8Array | null {
  const size = sealed.length - TAG_LEN;
  if (size < 0) return null;
  const d = m.createDecipheriv('aes-256-gcm', key, nonce);
  d.setAAD(aad);
  d.setAuthTag(sealed.slice(size));
  try { return join([...(size > 0 ? [d.update(sealed.subarray(0, size))] : []), d.final()], size); } catch { return null; }
}
