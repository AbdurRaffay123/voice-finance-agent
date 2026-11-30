const expo = require('eslint-config-expo/flat');
module.exports = [
  ...expo,
  { ignores: ['node_modules/**', '.tools/**', '.cache/**', 'android/**', 'ios/**', 'dist/**', 'release/**'] },
  { files: ['src/features/parser/**/*.ts', 'src/lib/**/*.ts'], rules: { 'no-restricted-imports': ['error', { patterns: ['react-native*', 'expo*', '@expo/*', 'react'] }] } },
];
