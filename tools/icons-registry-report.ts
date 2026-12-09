import fs from 'node:fs';
import path from 'node:path';
import { ICON_REGISTRY } from '../src/core/icons/icon-registry';

const output = path.resolve('scratch', 'icon-registry.html');
const entries = Object.entries(ICON_REGISTRY).sort(([left], [right]) => left.localeCompare(right));
const cards = entries.map(([name, icon]) => {
  const nodes = icon.fallback.map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).map(([key, value]) => `${key}="${value.replace(/"/g, '&quot;')}"`).join(' ')} />`).join('');
  return `<article data-name="${name}"><svg aria-hidden="true" fill="${icon.mode === 'fill' ? 'currentColor' : 'none'}" ${icon.mode === 'stroke' ? 'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' : ''} viewBox="${icon.viewBox}">${nodes}</svg><code>${name}</code><small>${icon.mode} fallback · ${icon.nativeId ? `native: ${icon.nativeId}` : 'fallback only'}</small></article>`;
}).join('');
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RaccoDeck icon registry</title><style>body{background:#f7f9fb;color:#172b4d;font:14px system-ui;margin:0;padding:32px}main{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));margin-top:20px}article{background:#fff;border:1px solid #d5dce5;border-radius:8px;display:grid;gap:8px;padding:14px}svg{color:#156d84;height:24px;width:24px}code{font-weight:700}small{color:#5e6c84}input{border:1px solid #a5adba;border-radius:5px;font:inherit;padding:9px;width:min(440px,100%)}</style><h1>RaccoDeck SVG icon registry</h1><p>${entries.length} bundled, declarative fallbacks. Native NetSuite icons are never included in this report.</p><input autofocus placeholder="Search icons" oninput="for(const card of document.querySelectorAll('article'))card.hidden=!card.dataset.name.includes(this.value.toLowerCase())"><main>${cards}</main></html>`;
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, html, 'utf8');
process.stdout.write(`Wrote ${entries.length} registry previews to ${output}\n`);
