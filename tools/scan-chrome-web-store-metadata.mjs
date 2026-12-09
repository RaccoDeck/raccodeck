import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Window } from 'happy-dom';

const projectRoot = resolve(import.meta.dirname, '..');
const profilesPath = resolve(projectRoot, 'src/core/source-credit-profiles.ts');
const outputPath = resolve(projectRoot, 'src/core/chrome-web-store-metadata.json');
const profiles = parseProfiles(await readFile(profilesPath, 'utf8')).filter((profile) => profile.chromeWebStoreUrl);
const checkedAt = new Date().toISOString();
const entries = [];

for (let index = 0; index < profiles.length; index += 3) {
  const batch = profiles.slice(index, index + 3);
  entries.push(...await Promise.all(batch.map((profile) => scanProfile(profile, checkedAt))));
}

const payload = Object.fromEntries(entries.sort((a, b) => a.id.localeCompare(b.id)).map(({ id, ...metadata }) => [id, metadata]));
await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

const available = entries.filter((entry) => entry.status === 'available').length;
console.log(`Chrome Web Store metadata: ${available}/${entries.length} listings available.`);
for (const entry of entries.filter((candidate) => candidate.status !== 'available')) {
  console.warn(`${entry.id}: ${entry.error ?? entry.status}`);
}

export function parseChromeWebStorePage(html, profile, checkedAtValue = new Date().toISOString()) {
  const window = new Window({ url: profile.chromeWebStoreUrl });
  window.document.documentElement.innerHTML = html;
  for (const element of window.document.querySelectorAll('script, style, svg, noscript')) element.remove();

  const text = normalizeText(window.document.body.textContent);
  const title = normalizeText(window.document.querySelector('h1')?.textContent) || profile.name;
  const escapedTitle = escapeRegExp(title);
  const ratingMatch = text.match(new RegExp(`${escapedTitle}([0-5](?:\\.\\d+)?)\\(([\\d,]+) ratings?\\)`));
  const usersMatch = text.match(/([\d,.]+(?:[KMB])?\+?)\s*users/i);
  const detailsMatch = text.match(/DetailsVersion(.+?)Updated(.+?)(?:Flag concern|Offered by)/i);
  const offeredByMatch = text.match(/Offered by(.+?)Size/i);
  const emailMatch = text.match(/Developer Email\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}?)(?=Non-trader|Trader|$)/i);

  return {
    checkedAt: checkedAtValue,
    developerEmail: emailMatch?.[1],
    offeredBy: normalizeText(offeredByMatch?.[1]),
    rating: ratingMatch ? Number(ratingMatch[1]) : undefined,
    ratingCount: ratingMatch ? parseInteger(ratingMatch[2]) : undefined,
    status: 'available',
    storeName: title,
    updated: normalizeStoreDate(detailsMatch?.[2]),
    userCount: parseCompactCount(usersMatch?.[1]),
    userCountLabel: usersMatch?.[1],
    version: normalizeText(detailsMatch?.[1]),
  };
}

function parseProfiles(source) {
  const profiles = [];
  let current;

  for (const line of source.split(/\r?\n/)) {
    const idMatch = line.match(/^\s{4}"id":\s*"([^"]+)"/);
    if (idMatch) {
      if (current) profiles.push(current);
      current = { id: idMatch[1] };
      continue;
    }
    if (!current) continue;

    const storeMatch = line.match(/^\s{4}"chromeWebStoreUrl":\s*"([^"]+)"/);
    if (storeMatch) current.chromeWebStoreUrl = storeMatch[1];
    const nameMatch = line.match(/^\s{4}"name":\s*"([^"]+)"/);
    if (nameMatch) current.name = nameMatch[1];
  }

  if (current) profiles.push(current);
  return profiles;
}

async function scanProfile(profile, checkedAtValue) {
  try {
    const url = new URL(profile.chromeWebStoreUrl);
    url.searchParams.set('hl', 'en-US');
    const response = await fetch(url, { headers: { 'accept-language': 'en-US,en;q=0.9' } });
    if (!response.ok) {
      return { checkedAt: checkedAtValue, error: `HTTP ${response.status}`, id: profile.id, status: 'unavailable' };
    }
    const parsed = parseChromeWebStorePage(await response.text(), profile, checkedAtValue);
    return { id: profile.id, ...removeUndefined(parsed) };
  } catch (error) {
    return {
      checkedAt: checkedAtValue,
      error: error instanceof Error ? error.message : String(error),
      id: profile.id,
      status: 'unavailable',
    };
  }
}

function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function normalizeStoreDate(value) {
  const normalized = normalizeText(value);
  if (!normalized) return undefined;
  const time = Date.parse(normalized);
  return Number.isNaN(time) ? normalized : new Date(time).toISOString().slice(0, 10);
}

function parseCompactCount(value) {
  const normalized = normalizeText(value).replace(/,/g, '').replace(/\+$/, '');
  const match = normalized.match(/^([\d.]+)([KMB])?$/i);
  if (!match) return undefined;
  const multiplier = { K: 1_000, M: 1_000_000, B: 1_000_000_000 }[match[2]?.toUpperCase()] ?? 1;
  return Math.round(Number(match[1]) * multiplier);
}

function parseInteger(value) {
  const parsed = Number.parseInt(String(value ?? '').replace(/,/g, ''), 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function removeUndefined(value) {
  return Object.fromEntries(Object.entries(value).filter(([, candidate]) => candidate !== undefined && candidate !== ''));
}
