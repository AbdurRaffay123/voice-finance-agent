/** Single source for text/amount limits: used by Zod, DB CHECKs and TextInput maxLength. */
export const LIMITS = {
  note: 500, personName: 60, categoryName: 40, alias: 40, aliasesMax: 20, keyword: 40, keywordsMax: 50,
  phone: 24, personNotes: 500, sourceName: 60, learnedTerm: 60, transcript: 20000, recordingSeconds: 600,
  backupPasswordMin: 8, backupPasswordMax: 128, search: 80, attachmentsPerEntry: 20,
} as const;
/** Per-entry cap. 90 such rows still sum below 2^53; larger sums go through SQLite 64-bit integers. */
export const MAX_AMOUNT_MINOR = 100_000_000_000_000;
