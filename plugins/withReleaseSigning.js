// Signs release builds with signing/voiceledger.keystore (gitignored). Without it, release uses the debug key.
const { withAppBuildGradle } = require('expo/config-plugins');
module.exports = (config) => withAppBuildGradle(config, (c) => {
  let g = c.modResults.contents;
  if (!g.includes('vlSigning')) {
    g = g.replace(/android \{/, `def vlSigning = new Properties()
def vlFile = rootProject.file('../signing/keystore.properties')
if (vlFile.exists()) vlFile.withInputStream { vlSigning.load(it) }

android {`);
    g = g.replace(/signingConfigs \{/, `signingConfigs {
        if (vlFile.exists()) {
            vlRelease {
                storeFile rootProject.file('../signing/voiceledger.keystore')
                storePassword vlSigning['storePassword']
                keyAlias vlSigning['keyAlias']
                keyPassword vlSigning['keyPassword']
            }
        }`);
    const before = g;
    g = g.replace(/(release \{[^}]*?)signingConfig signingConfigs\.debug/, '$1signingConfig vlFile.exists() ? signingConfigs.vlRelease : signingConfigs.debug');
    if (g === before) throw new Error('[SIGNING_PATCH] release signingConfig not found in app/build.gradle');
  }
  c.modResults.contents = g;
  return c;
});
