import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  // index.html (src/main.tsx) is picked up by the Vite plugin; vite.shared.ts is imported
  // by both Vite configs, which knip does not follow on its own.
  entry: ['src/workers/*.worker.ts', 'vite.shared.ts'],
  ignoreDependencies: [
    // Planned streaming HTML parser; the lint rule against DOMParser points to it.
    'htmlparser2',
    // Source of the self-hosted OCR bundle copied into public/vendor/tesseract.
    'tesseract.js',
    'tesseract.js-core'
  ],
  // The deployment tool belongs to deploy/, a project of its own; the workflow runs it there.
  ignoreBinaries: ['wrangler'],
  ignoreExportsUsedInFile: true,
  ignore: [
    // Detached React controls kept for the redesign; not wired into the shell yet.
    'src/components/TableControls.tsx'
  ],
  // Node tooling in scripts/ is reached through package.json scripts. styles.css imports
  // tailwindcss, which knip does not see as used otherwise.
  project: ['src/**/*.{ts,tsx,js,css}', 'styles.css', 'scripts/**/*.mjs']
};

export default config;
