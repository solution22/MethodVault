import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { devServerHeaders, previewServerHeaders } from './security-headers';

/**
 * Method Vault staff SPA — Vite 7 / React 19 / TypeScript strict.
 *
 * Static build, no SSR, no server runtime. Plan §3: "a static build enables hash-based CSP with
 * no nonce server, and a bucket+CDN is not a live target". Nothing in this config may introduce
 * an SSR entry, a prerender step or a service worker.
 */
const DEV_CSP_RELAXED = process.env['MV_DEV_CSP_RELAXED'] === '1';

export default defineConfig({
  plugins: [react(), tailwindcss()],

  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },

  server: {
    port: 5173,
    strictPort: true,
    headers: devServerHeaders(DEV_CSP_RELAXED),
  },

  // `vite preview` serves the real production bundle. Its headers are the production headers,
  // never the relaxed dev set — this is the surface E2E and the CSP conformance test must use.
  preview: {
    port: 4173,
    strictPort: true,
    headers: previewServerHeaders(),
  },

  worker: {
    // Module workers only. A classic worker cannot use ES imports and would push us toward
    // importScripts(), which is a script-injection shape we do not want anywhere near crypto.
    format: 'es',
  },

  build: {
    target: 'es2023',
    // Source maps are NOT emitted for production. A sourcemap republishes the entire readable
    // source of the crypto and lock paths next to the bundle, and it makes any future error
    // reporter far more likely to capture surrounding locals. Build them in CI as a separate,
    // access-controlled artefact if they are ever needed for triage.
    sourcemap: false,
    // Keep bundle output auditable: plan §12 requires reproducible builds with published
    // artefact hashes, which means deterministic, inspectable output rather than the smallest
    // possible output.
    minify: 'esbuild',
    rollupOptions: {
      output: {
        // Stable, content-hashed names so a published artefact hash means something.
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },

  // No PWA plugin. No workbox. No service worker of any kind — see src/security/no-service-worker.ts.
  // A service worker is a persistent, same-origin, cache-backed man-in-the-middle that survives
  // reload and outlives the lock state machine. It is banned outright (CLAUDE.md, docs/07).

  define: {
    // Compile-time flag so dev-only tripwires (entropy guard, Secret invariants, cache scanner)
    // are provably absent from the production bundle rather than merely inactive in it.
    __MV_DEV__: JSON.stringify(process.env['NODE_ENV'] !== 'production'),
  },

  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: [],
  },
});
