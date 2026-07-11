import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'scripts', 'db/seed.ts', '**/*.bak']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // any 是已知技术债，先 warn 不阻塞构建；核心文件仍需逐步替换
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    // shadcn/ui 组件习惯导出非组件（如 variants / context），关闭 fast-refresh 检查
    files: ['src/components/ui/**/*.{ts,tsx}', 'src/components/decision-engine/**/*.{ts,tsx}'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    // providers 通常导出 client/hook 等非组件，关闭 fast-refresh 检查
    files: ['src/providers/**/*.{ts,tsx}'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
])
