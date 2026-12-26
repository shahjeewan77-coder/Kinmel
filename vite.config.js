import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { createLocalPostgresPlugin } from './server/localPostgresPlugin.js';

export default defineConfig(({ mode }) => {
  const env = {
    ...loadEnv(mode, process.cwd(), ''),
    ...loadEnv(mode, path.resolve(process.cwd(), 'database'), ''),
  };

  return {
    plugins: [react(), createLocalPostgresPlugin(env)],
  };
});
