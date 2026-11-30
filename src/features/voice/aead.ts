import { gcmOpen, gcmSeal, type GcmModule } from '@/features/app/gcm';
import { LibError } from '@/lib/currency';
import type { Aead } from './sealed';

/** The shared AES-GCM with the key and the error wording of recordings. */
export function makeAead(m: GcmModule, key: Uint8Array): Aead {
  return {
    seal: (nonce, aad, plain) => {
      const out = gcmSeal(m, key, nonce, aad, plain);
      if (out === null) throw new LibError('AUDIO_SEAL', 'The phone could not encrypt the recording.');
      return out;
    },
    open: (nonce, aad, sealed) => {
      const out = gcmOpen(m, key, nonce, aad, sealed);
      if (out === null) throw new LibError('AUDIO_DAMAGED', 'A part of this recording is damaged.');
      return out;
    },
  };
}
