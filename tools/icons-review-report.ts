import fs from 'node:fs';
import path from 'node:path';
import { ICON_REGISTRY, type IconName } from '../src/core/icons/icon-registry';

const root = path.resolve('.');
const audit = fs.readFileSync(path.join(root, 'scratch', 'icon-factorization-audit.md'), 'utf8');
const currentDecisionsPath = path.join(root, 'scratch', 'raccodeck-icon-decisions.json');
// Existing locally reviewed icon choices remain usable after the product rename.
const decisionsPath = fs.existsSync(currentDecisionsPath)
  ? currentDecisionsPath
  : path.join(root, 'scratch', 'powertoys-icon-decisions.json');
const decisions = JSON.parse(fs.readFileSync(decisionsPath, 'utf8')) as { decisions: Record<string, string> };
const alternatives: Record<string, readonly IconName[]> = {
  'file-diff': ['file-diff', 'code', 'clipboard'], tag: ['tag', 'table', 'file-code'], route: ['route', 'database', 'layout'],
  table: ['table', 'paintbrush', 'file-diff'], download: ['download', 'history', 'file-code'], 'file-csv': ['file-csv', 'download', 'table'], 'file-tsv': ['file-tsv', 'download', 'table'], copy: ['copy', 'clipboard', 'download'],
  warning: ['warning', 'shield', 'eye-off'], 'star / star-filled': ['star', 'star-filled', 'badge'], activity: ['activity', 'terminal', 'database'],
};
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function preview(name: IconName): string {
  const icon = ICON_REGISTRY[name];
  const nodes = icon.fallback.map(([tag, attrs, content]) => `<${tag} ${Object.entries(attrs).map(([key, value]) => `${key}="${value}"`).join(' ')}>${content ?? ''}</${tag}>`).join('');
  return `<svg fill="${icon.mode === 'fill' ? 'currentColor' : 'none'}" ${icon.mode === 'stroke' ? 'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' : ''} viewBox="0 0 24 24">${nodes}</svg>`;
}
const cards = audit.split(/\r?\n/).filter((line) => line.startsWith('| `src/')).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim())).filter(([location]) => decisions.decisions[location.replaceAll('`', '')] === 'review').map(([location, finding, proposed, action, evidence]) => {
  const id = location.replaceAll('`', '');
  const key = proposed.replaceAll('`', '');
  const moduleName = id.match(/src\/modules\/([^/]+)/)?.[1] ?? 'surface partagée';
  const options = alternatives[key] ?? [key.split(' / ')[0] as IconName, 'sparkles', 'panel'];
  return `<article data-id="${escape(id)}"><header><strong>${escape(moduleName)}</strong><small>${escape(id)}</small><p>Élément actuel : ${escape(evidence.replaceAll('`', ''))}</p><small>${escape(finding)}</small></header><div class="options">${options.map((name) => `<button data-icon="${name}" type="button">${preview(name)}<span>${name}</span></button>`).join('')}</div></article>`;
}).join('');
const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Révision des pictogrammes RaccoDeck</title><style>body{background:#f7f9fb;color:#172b4d;font:14px system-ui;margin:0;padding:32px}main{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(370px,1fr));margin-top:18px}article{background:#fff;border:1px solid #d5dce5;border-radius:8px;padding:14px}header{display:grid;gap:4px}small,pre{color:#5e6c84}pre{font:11px ui-monospace,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.options{display:grid;gap:8px;grid-template-columns:repeat(3,1fr);margin-top:12px}.options button{align-items:center;background:#fff;border:1px solid #a5adba;border-radius:6px;color:#172b4d;cursor:pointer;display:grid;gap:6px;justify-items:center;padding:10px}.options button.is-selected{background:#dff7e8;border:2px solid #27834d}.options svg{color:#156d84;height:28px;width:28px}.options span{font-size:12px}.toolbar{display:flex;gap:8px}.toolbar button{background:#156d84;border:0;border-radius:5px;color:#fff;cursor:pointer;font:inherit;padding:9px 12px}</style><h1>Révision des pictogrammes</h1><p>Voici les éléments marqués « À revoir ». Choisis le pictogramme qui te paraît le plus juste ; tes choix seront exportés avec les décisions précédentes.</p><div class="toolbar"><button id="export" type="button">Exporter les choix</button></div><main>${cards}</main><script>const storageKey='nsp-icon-review-overrides-v1';const state=JSON.parse(localStorage.getItem(storageKey)||'{}');function paint(card){for(const b of card.querySelectorAll('[data-icon]'))b.classList.toggle('is-selected',state[card.dataset.id]===b.dataset.icon)}for(const card of document.querySelectorAll('article')){paint(card);card.onclick=e=>{const button=e.target.closest('[data-icon]');if(!button)return;state[card.dataset.id]=button.dataset.icon;localStorage.setItem(storageKey,JSON.stringify(state));paint(card)}}document.querySelector('#export').onclick=()=>{const payload={generatedAt:new Date().toISOString(),iconOverrides:state};const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='raccodeck-icon-review-overrides.json';a.click();URL.revokeObjectURL(url)};</script></html>`;
const output = path.join(root, 'scratch', 'icon-review.html');
fs.writeFileSync(output, html, 'utf8');
process.stdout.write(`Wrote review concepts to ${output}\n`);
