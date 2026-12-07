import js from '@eslint/js';
import globals from 'globals';

/** Apps Script services and the HtmlService client bridge. */
const appsScript = {
  SpreadsheetApp: 'readonly', DriveApp: 'readonly', Utilities: 'readonly', PropertiesService: 'readonly',
  CacheService: 'readonly', LockService: 'readonly', Session: 'readonly', HtmlService: 'readonly',
};

export default [
  { ignores: ['node_modules/**'] },
  js.configs.recommended,
  {
    // Server code. Top-level functions are entry points (menu items, google.script.run, doGet),
    // so "unused" functions and constants are expected; empty catch blocks are deliberate best-effort cleanup.
    files: ['bordro-imza/Kod.gs'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...appsScript, console: 'readonly' } },
    rules: {
      'no-unused-vars': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: globals.node },
  },
];
