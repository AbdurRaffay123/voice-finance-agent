// Privacy hardening + bundled model. Debug builds keep INTERNET for Metro; release builds have none.
const { withAndroidManifest, withDangerousMod, withAppBuildGradle } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');
const MODEL = 'ggml-base.en-q5_1.bin';
const REMOVED = [
  'android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_WIFI_STATE', 'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_EXTERNAL_STORAGE',
];
const domains = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
const ex = (p) => domains.map((d) => `${p}<exclude domain="${d}" path="."/>`).join('\n');
module.exports = function withPrivateAndroid(config) {
  config = withAndroidManifest(config, (c) => {
    const a = c.modResults.manifest.application[0].$;
    a['android:allowBackup'] = 'false';
    a['android:fullBackupContent'] = 'false';
    a['android:dataExtractionRules'] = '@xml/vl_data_extraction';
    return c;
  });
  config = withDangerousMod(config, ['android', (c) => {
    const main = path.join(c.modRequest.platformProjectRoot, 'app/src/main');
    const rel = path.join(c.modRequest.platformProjectRoot, 'app/src/release');
    for (const d of [path.join(main, 'res/xml'), path.join(main, 'assets/models'), rel]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(main, 'res/xml/vl_data_extraction.xml'),
      `<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n  <cloud-backup>\n${ex('    ')}\n  </cloud-backup>\n  <device-transfer>\n${ex('    ')}\n  </device-transfer>\n</data-extraction-rules>\n`);
    fs.writeFileSync(path.join(rel, 'AndroidManifest.xml'),
      `<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">\n${REMOVED.map((p) => `  <uses-permission android:name="${p}" tools:node="remove"/>`).join('\n')}\n  <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" tools:node="replace"/>\n</manifest>\n`);
    const src = path.join(c.modRequest.projectRoot, 'assets/models', MODEL);
    if (!fs.existsSync(src)) throw new Error('[MODEL_MISSING] run: npm run model');
    fs.copyFileSync(src, path.join(main, 'assets/models', MODEL));
    return c;
  }]);
  return withAppBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes("noCompress 'bin'"))
      c.modResults.contents = c.modResults.contents.replace(/androidResources \{/, "androidResources {\n        noCompress 'bin'");
    if (!c.modResults.contents.includes("noCompress 'bin'"))
      c.modResults.contents = c.modResults.contents.replace(/android \{/, "android {\n    androidResources { noCompress 'bin' }");
    return c;
  });
};
