import fs from 'node:fs';
import path from 'node:path';
import { ICON_REGISTRY, type IconName } from '../src/core/icons/icon-registry';

const audit = fs.readFileSync(path.resolve('scratch', 'icon-factorization-audit.md'), 'utf8');
const rows = audit.split(/\r?\n/).filter((line) => line.startsWith('| `src/'));
const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function iconPreview(key: string): string {
  const names = key.split(' / ') as IconName[];
  const previews = names.map((name) => {
    const icon = ICON_REGISTRY[name];
    if (!icon) return '';
  const nodes = icon.fallback.map(([tag, attributes, content]) => `<${tag} ${Object.entries(attributes).map(([attribute, value]) => `${attribute}="${value.replace(/"/g, '&quot;')}"`).join(' ')}>${content ?? ''}</${tag}>`).join('');
    return `<svg aria-hidden="true" fill="${icon.mode === 'fill' ? 'currentColor' : 'none'}" ${icon.mode === 'stroke' ? 'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' : ''} viewBox="0 0 24 24">${nodes}</svg>`;
  }).join('');
  return previews || '<span class="no-icon">Exception</span>';
}
const cards = rows.map((line) => {
  const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
  const [location, finding, proposed, action, evidence] = cells;
  const key = proposed.replaceAll('`', '');
  const id = location.replaceAll('`', '');
  return `<article data-id="${escapeHtml(id)}" data-search="${escapeHtml([location, key, action, evidence].join(' ').toLowerCase())}"><div class="preview">${iconPreview(key)}</div><div><code>${escapeHtml(key)}</code><strong>${escapeHtml(id)}</strong><p>${escapeHtml(finding)}</p><small>${escapeHtml(action)}</small><div class="decisions"><button data-decision="approved" type="button">Approuvé</button><button data-decision="review" type="button">À revoir</button><button data-decision="exception" type="button">Exception</button></div><pre>${escapeHtml(evidence.replaceAll('`', ''))}</pre></div></article>`;
}).join('');
const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RaccoDeck icon factorization</title><style>body{background:#f7f9fb;color:#172b4d;font:14px system-ui;margin:0;padding:32px}.toolbar{align-items:center;display:flex;flex-wrap:wrap;gap:10px}input,button{border:1px solid #a5adba;border-radius:5px;font:inherit;padding:8px 10px}input{width:min(520px,100%)}button{background:#fff;color:#172b4d;cursor:pointer}.decisions{display:flex;gap:6px;margin-top:9px}.decisions button.is-approved{background:#dff7e8;border-color:#4ca46b}.decisions button.is-review{background:#fff4d6;border-color:#bd8616}.decisions button.is-exception{background:#e8eefb;border-color:#6685c2}main{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(390px,1fr));margin-top:20px}article{align-items:start;background:#fff;border:1px solid #d5dce5;border-radius:8px;display:grid;gap:12px;grid-template-columns:56px 1fr;padding:14px}.preview{align-items:center;background:#e5f1f4;border-radius:6px;color:#156d84;display:flex;gap:3px;height:40px;justify-content:center;width:56px}.preview svg{height:21px;width:21px}code,strong,small{display:block}strong{font-size:12px;margin-top:3px}p{margin:7px 0 3px}small{color:#5e6c84}pre{color:#5e6c84;font:11px ui-monospace,monospace;margin:8px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.no-icon{color:#5e6c84;font-size:10px}</style><h1>Factorisation des icônes RaccoDeck</h1><p>${rows.length} occurrences source. Tes décisions restent localement dans ce navigateur ; exporte le JSON et renvoie-le moi.</p><div class="toolbar"><input autofocus placeholder="Rechercher emplacement, icône ou action" oninput="for(const card of document.querySelectorAll('article'))card.hidden=!card.dataset.search.includes(this.value.toLowerCase())"><button id="export" type="button">Exporter les décisions JSON</button><button id="reset" type="button">Réinitialiser</button></div><main>${cards}</main><script>const key='nsp-icon-factorization-decisions-v1';const state=JSON.parse(localStorage.getItem(key)||'{}');function paint(card){const value=state[card.dataset.id];for(const button of card.querySelectorAll('[data-decision]'))button.classList.toggle('is-'+button.dataset.decision,value===button.dataset.decision)}for(const card of document.querySelectorAll('article')){paint(card);card.addEventListener('click',event=>{const button=event.target.closest('[data-decision]');if(!button)return;state[card.dataset.id]=button.dataset.decision;localStorage.setItem(key,JSON.stringify(state));paint(card)})}document.querySelector('#export').onclick=()=>{const payload={generatedAt:new Date().toISOString(),decisions:state};const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='raccodeck-icon-decisions.json';link.click();URL.revokeObjectURL(url)};document.querySelector('#reset').onclick=()=>{if(confirm('Supprimer toutes les décisions locales ?')){localStorage.removeItem(key);location.reload()}};</script></html>`;
const output = path.resolve('scratch', 'icon-factorization.html');
fs.writeFileSync(output, html, 'utf8');
process.stdout.write(`Wrote ${rows.length} factorization previews to ${output}\n`);
