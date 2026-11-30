import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'VoiceLedger',
  slug: 'voiceledger',
  scheme: 'voiceledger',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  android: {
    package: 'app.voiceledger.local',
    versionCode: 1,
    allowBackup: false,
    permissions: ['android.permission.RECORD_AUDIO', 'android.permission.USE_BIOMETRIC'],
    adaptiveIcon: {
      backgroundColor: '#0F766E',
      foregroundImage: './assets/android-icon-foreground.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
  },
  ios: { bundleIdentifier: 'app.voiceledger.local', supportsTablet: false },
  plugins: [
    ['expo-router', { sitemap: false }],
    ['expo-sqlite', { useSQLCipher: true }],
    ['expo-audio', { microphonePermission: 'VoiceLedger uses the microphone to record your entries. Audio stays on this phone.' }],
    ['expo-build-properties', { android: { buildArchs: ['arm64-v8a', 'x86_64'] } }],
    './plugins/withPrivateAndroid',
    './plugins/withReleaseSigning',
  ],
  experiments: { typedRoutes: true },
};
export default config;
