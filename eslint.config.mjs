import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';

export default [
  {
    ignores: [
      'node_modules/**',
      'mcp-server/node_modules/**',
      'mcp-server/dist/**',
      'mcp-server/.data/**',
      'ios/**',
      'android/**',
      'coverage/**',
      'dist/**',
      '.expo/**',
      'src/infra/db/migrations/**',
    ],
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react-native',
                'react-native-*',
                'expo',
                'expo-*',
                '@expo/*',
                'drizzle-orm',
                'drizzle-orm/*',
                'better-sqlite3',
                '@infra/*',
                '@ui/*',
                '@modules/*',
              ],
              message:
                'Pure domain logic in src/domain/** must have zero React Native, Expo, UI, or SQLite imports.',
            },
          ],
        },
      ],
    },
  },
];
