module.exports = {
  root: true,
  env: {
    node: true,
    es2022: true
  },
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'script'
  },
  ignorePatterns: [
    'node_modules/',
    'frontend/',
    'dist/',
    'build/',
    'coverage/'
  ],
  rules: {
    'no-unreachable': 'error',
    'no-dupe-keys': 'error',
    'no-duplicate-case': 'error',
    'no-unsafe-finally': 'error',
    'no-unexpected-multiline': 'error',
    'valid-typeof': 'error',
    'no-constant-condition': ['error', { checkLoops: false }],
    'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }]
  }
};
