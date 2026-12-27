/** ESLint configuration for RetroMad */
module.exports = {
  env: {
    browser: true,
    es2022: true,
    node: true,
  },
  extends: [
    'eslint:recommended',
    'plugin:react/recommended',
    'prettier',
  ],
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
  },
  plugins: [
    'react',
    'prettier',
  ],
  rules: {
    'react/react-in-jsx-scope': 'off',
    'no-console': 'warn',
    'react-hooks/exhaustive-deps': 'warn',
  },
};