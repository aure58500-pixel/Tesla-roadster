#!/usr/bin/env node
/**
 * Starts either the Vite dev server (default) or a static server for `dist/` (`--dist`).
 * Used by the automated visual tests; for day-to-day work prefer `npm run dev` / `npm run preview`.
 */
import { createServer, preview } from 'vite';

const useDist = process.argv.includes('--dist');
const LISTEN = Number(process.env.SERVE_AT ?? (useDist ? 4173 : 5173));

if (useDist) {
  const server = await preview({ preview: { port: LISTEN, strictPort: true, host: '127.0.0.1' } });
  server.printUrls();
} else {
  const server = await createServer({ server: { port: LISTEN, strictPort: true, host: '127.0.0.1' } });
  await server.listen();
  server.printUrls();
}
