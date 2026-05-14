import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    alias: {
      '../db/postgres': path.resolve(__dirname, 'src/db/postgres.js'),
    },
  },
});
