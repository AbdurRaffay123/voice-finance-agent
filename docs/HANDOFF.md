# Handoff (work in flight)

Build rules: `source .tools/env.sh` first; tools and caches stay in this folder. Never commit the spec, model, APK or keys.

| Step | State |
|---|---|
| 1 Proof APK | Passed on x86_64 emulator, airplane mode: SQLCipher, scrypt, Whisper, 16 kHz mic, Skia. No INTERNET permission. Phone NOT tested |
| 2 Core | Done; reviewer's 17 defects fixed; tests pass in Node only |
| 3 Parser 1.1.0 | Blind exam 1 (1.0.0): 229/273 = 83.9%, now development data. Blind exam 2 (one run): 291/310 = 93.9% strict, 0 silent wrong amounts, type/amount/currency/date/person 100%. All 19 strict misses: label "Bills", parser said a Bills subcategory. Self-corrections are not in exam 2 |
| 4-7 Screens | Built; 1,214 tests pass. Emulator-tested: onboarding, manual entry, voice record/pause/review/save, repayment, list, charts, backup creation. NOT device-tested: restore, receipts, lock, reminders, 50k rows |
| 8 APK and push | arm64 test APK in release/ (signed, no INTERNET). Not pushed. UNDECIDED: GitHub username + noreply email; test phone |

Known parser gaps: docs/PARSER.md. Disk: check before every Gradle build (15 GB free on 2026-12-01); a full clean build took 71 min.

Known gaps: formatMoney always shows .00; no noise suppression (expo-audio limit); budget alerts have no code; no Maestro run yet; iOS not built.
UNDECIDED: "Other income" category; may loans carry a category; lakh grouping for PKR.
