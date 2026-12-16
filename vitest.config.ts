import { defineConfig, configDefaults } from 'vitest/config';

export default defineConfig({
  test: {
    fsModuleCache: true,
    exclude: [
      ...configDefaults.exclude,
      'temp/**',
      'dist/**',
      '.codebuddy/**',
    ],
  },
});
