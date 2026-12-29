import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { landingInDev } from './build/landing.ts';
import { offlineBundle } from './build/offline-bundle.ts';
import { pdfAssets } from './build/pdf-assets.ts';

const pageFile = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const pages = ['index.html', 'landing.html'].map(pageFile).filter((file) => existsSync(file));

export default defineConfig({
  plugins: [react(), pdfAssets(), landingInDev(), offlineBundle()],
  build: {
    // Parallel checkouts of the same workspace can build side by side.
    outDir: process.env.READER_OUT_DIR ?? 'dist',
    rolldownOptions: {
      input: pages,
      output: {
        assetFileNames: (asset) => asset.names.includes('eng.traineddata.gz')
          // Keep the model's compressed bytes intact across static HTTP servers.
          ? 'assets/eng.traineddata-[hash].bin'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
});
