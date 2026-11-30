# voice-finance-agent

VoiceLedger: a private, offline, voice-first personal finance app (Expo / React Native, Android first).
No account, no server, no analytics. Release builds have no internet permission.

## Build (Android)
Needs Node 22.13+, JDK 17 and the Android SDK.

    npm ci
    npm run model                      # downloads the speech model once, checksum verified
    npx expo prebuild -p android
    cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a

Release builds are signed from `signing/` (not in git). Without it they use the debug key.

## Checks
    npm run typecheck && npm run lint && npm test

See `docs/DECISIONS.md`, `docs/PARSER.md`, `docs/UI_CONTRACT.md` and `docs/HANDOFF.md` (what is and is not tested).
