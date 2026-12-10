import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const root = new URL('../', import.meta.url);
const output = new URL('.output/pages/', root);
const visuals = {
  '/icon/96.png': 'image/png',
  '/guide/screenshots/options-redwood-redacted.svg': 'image/svg+xml',
};
const imageUrls = new Map(await Promise.all(Object.entries(visuals).map(async ([path, type]) => {
  const bytes = await readFile(new URL(`public${path}`, root));
  return [path, `data:${type};base64,${bytes.toString('base64')}`];
})));
function imageUrl(path) {
  if (!imageUrls.has(path)) throw new Error(`Unapproved showcase image: ${path}`);
  return imageUrls.get(path);
}

// Vite resolves the same module metadata and import.meta.glob as the extension.
// Only rendered markup and the reviewed images leave this build process.
const server = await createServer({
  configFile: false,
  root: fileURLToPath(root),
  appType: 'custom',
  publicDir: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  define: { __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production') },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});

try {
  const { ShowcasePage } = await server.ssrLoadModule('/src/ui/components/ShowcasePage.tsx');
  const markup = renderToStaticMarkup(createElement(ShowcasePage, { documentMode: true, imageUrl }));
  const css = await readFile(new URL('tools/showcase-document.css', root), 'utf8');
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Explore the RaccoDeck open-source NetSuite toolbox, test the beta and contribute a module.">
  <title>RaccoDeck – Open Source Showcase</title>
  <link rel="icon" href="${imageUrl('/icon/96.png')}">
  <style>${css}</style>
</head>
<body>${markup}</body>
</html>
`;
  await mkdir(output, { recursive: true });
  const existing = await readdir(output, { withFileTypes: true });
  if (existing.some(entry => entry.name !== 'index.html' || !entry.isFile())) {
    throw new Error('Unexpected files in .output/pages. Use an empty artifact directory.');
  }
  await writeFile(new URL('index.html', output), html);
  console.log(`Public showcase: .output/pages/index.html (${Buffer.byteLength(html)} bytes)`);
} finally {
  await server.close();
}
