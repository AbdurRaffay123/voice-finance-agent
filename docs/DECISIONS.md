# Decisions and deviations from the spec

| # | Decision | Reason |
|---|---|---|
| 1 | Record with `expo-audio` PCM stream (WAV file writer), not the recorder | The Android recorder has no WAV/PCM output format |
| 2 | Bundle `ggml-base.en-q5_1` in the APK (SHA-256 pinned in `scripts/fetch-model.mjs`); release builds remove INTERNET | Owner choice; strongest privacy. Replaces the in-app download of §6/§9 |
| 3 | `amountMinor` is nullable while parsing; save is blocked until filled | Spec needs both an integer and MISSING_AMOUNT |
| 4 | `parse()` returns `{ entries, unparsed }` | "Never drop information" needs Unparsed chunks |
| 5 | Exchange rates are from/to pairs with decimal text | A single rateToBase breaks when the base currency changes; floats are banned |
| 6 | Added loan due dates, allocations, income source, batch drafts, standalone receipts | Required by §4 but missing from §5 tables |
| 7 | SQLCipher database, no Android backup or device transfer | Spec does not define encryption at rest |
| 8 | `victory-native` 42.0.1 | 43.x needs a Skia version newer than Expo SDK 58 supports |
| 9 | `expo-notifications` not used | It pulls in Firebase Messaging. Replacement for local reminders: see HANDOFF |
| 10 | `react-dom` pinned to 19.3.0; import `whisper.rn/index`; `babel-preset-expo` direct dependency | Peer mismatch; no root export; not hoisted by npm |
| 11 | npm install scripts are blocked (`ignore-scripts=true`) | Supply-chain safety |
| 12 | 220-sentence blind exam written by a separate agent, not committed | The 98% corpus is written by the parser author and can be overfitted |
| 13 | Own small SQL migrator (`src/db/migrate.ts`) | Drizzle's runs inside a transaction, where `foreign_keys=OFF` has no effect; a table rebuild could cascade-delete rows |
| 14 | Period comparison: unfinished period uses the same elapsed days; finished uses whole vs whole | Fair comparison |
| 15 | Expense/income category kind must match the entry type | Prevents income in expense categories |
| 16 | `expo-keep-awake` keeps the screen on while recording | Screen-off pauses the recording |
| 17 | Local reminders: own Kotlin module `modules/local-reminders` (AlarmManager, no Google services) | Replaces expo-notifications |
| 18 | One AES-GCM helper `src/features/app/gcm.ts` for recordings and backups | No duplicate crypto code |
| 19 | `fflate` removed; WRITE_EXTERNAL_STORAGE kept only up to Android 9 | Unused; needed by the camera there |
| 20 | Release signing from `signing/` (gitignored) | Key must never be committed; owner keeps a copy |
