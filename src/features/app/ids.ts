import { getRandomBytes } from 'expo-crypto';
import { newId } from '@/lib/ids';

/** New row id. Make it once per form (useState(makeId)), not per tap, so a repeated save is the same row. */
export const makeId = (): string => newId(getRandomBytes);
