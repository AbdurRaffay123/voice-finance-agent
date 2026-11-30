// Pure-TypeScript suites (parser, lib, db via node:sqlite). Screens are covered on device.
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  transform: { '\\.[jt]s$': ['babel-jest', { configFile: false, babelrc: false, presets: ['babel-preset-expo']}] },
  modulePathIgnorePatterns: ['<rootDir>/.cache', '<rootDir>/.tools', '<rootDir>/android'],
};
