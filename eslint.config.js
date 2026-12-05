import globals from 'globals';

const rules = {
  eqeqeq: 'error',
  'no-constant-binary-expression': 'error',
  'no-dupe-keys': 'error',
  'no-unreachable': 'error',
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'none' }],
  'no-var': 'error',
};

export default [
  { ignores: ['dist/'] },
  { files: ['src/**/*.js'], languageOptions: { globals: globals.browser }, rules },
  { files: ['test/**/*.js', '*.config.js'], languageOptions: { globals: globals.node }, rules },
];
