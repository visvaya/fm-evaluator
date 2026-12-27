import path from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';

import packageJson from './package.json' with { type: 'json' };

import type { UserConfig } from 'vite';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

// package.json is the only source of the app version; the define below makes it available
// to the dev server, the build and Vitest through import.meta.env.APP_VERSION.
export const APP_VERSION: string = packageJson.version;

export function createSharedViteConfig(): UserConfig {
  return {
    define: {
      'import.meta.env.APP_VERSION': JSON.stringify(APP_VERSION)
    },
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(currentDirectory, 'src')
      }
    }
  };
}
