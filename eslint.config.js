import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import unusedImports from 'eslint-plugin-unused-imports';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tsconfigRootDir = path.dirname(fileURLToPath(import.meta.url));

export default tseslint.config(
  {
    ignores: [
      'dist',
      'node_modules',
      'connect-web/**',
      // Not part of the app: agent worktrees and notes, server-side patches,
      // operations scripts and test fixtures. None of them are in a tsconfig
      // the parser knows about, so linting them only ever produced parse errors.
      '.claude/**',
      'backend-patches/**',
      'docs/**',
      'ops/**',
      'scripts/**',
      'tests/**',
      '**/*.bak*',
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        project: ['./tsconfig.json', './tsconfig.app.json', './tsconfig.node.json'],
        tsconfigRootDir,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      'unused-imports': unusedImports,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['off'],
      'react-hooks/exhaustive-deps': ['off'],
      '@typescript-eslint/ban-tslint-comment': 'error',
      '@typescript-eslint/no-explicit-any': 'off',
      /* An underscore prefix is this codebase's way of saying "deliberately
         unused" - a caught error nobody inspects, a handler argument the
         signature requires. Without these patterns every such place was an
         error, so the rule was reporting convention rather than mistakes. */
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/ban-ts-comment': 'error',
      'unused-imports/no-unused-imports': 'error',
    },
  },
  {
    /* Tests, tool configs and the browser journeys are real source and are
       linted - but no tsconfig project lists them, so type-aware parsing can
       only ever report "file not found in any of the provided project(s)".
       That one config gap was 81 of the 89 errors that kept lint report-only. */
    files: ['**/*.test.{ts,tsx}', 'vitest.config.ts', 'playwright.config.ts', 'e2e/**/*.ts'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { project: false, projectService: false },
    },
  },
  {
    // Video meetings surface: keep debug logging out of shipped code.
    // console.warn / console.error are still allowed for real error paths.
    files: [
      'src/pages/video-meetings/**/*.{ts,tsx}',
      'src/pages/meetings/video-section/**/*.{ts,tsx}',
      'src/context/jitsi-context.tsx',
    ],
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
);
