import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

declare const process: { readonly env: Record<string, string | undefined> };

// Settings come only from the invoking process; never load dotenv files.
export default defineConfig(({ mode }) => ({
  envDir: false,
  plugins: mode === 'static' ? [{
    name: 'static-project-views',
    transformIndexHtml(html: string) {
      return html.replace(/<button id="(?:plan|scan)-tab"[^>]*>[\s\S]*?<\/button>/g, '')
        .replace(/<section id="(?:plan|scan)-panel"[^>]*>\s*<\/section>/g, '');
    },
  }] : [],
  resolve: {
    alias: [{ find: /^three$/, replacement: fileURLToPath(new URL('./src/renderer.ts', import.meta.url)) }],
  },
  optimizeDeps: { exclude: ['three'] },
  server: {
    host: process.env.CAMPERVAN_UI_HOST ?? '0.0.0.0',
    port: Number(process.env.CAMPERVAN_UI_PORT ?? '5173'),
    strictPort: true,
    proxy: {
      '/api': { target: process.env.CAMPERVAN_API_TARGET ?? 'http://127.0.0.1:8000' },
      '/viewer-assets': { target: process.env.CAMPERVAN_API_TARGET ?? 'http://127.0.0.1:8000' },
      '/viewer-socket': { target: process.env.CAMPERVAN_VIEWER_TARGET ?? 'ws://127.0.0.1:3939', ws: true },
    },
  },
  build: {
    target: 'es2022', // The local Chrome app supports the renderer module's top-level await.
    outDir: '../src/campervan/web',
    emptyOutDir: true,
    assetsDir: 'assets',
  },
  test: { environment: 'node' },
}));
