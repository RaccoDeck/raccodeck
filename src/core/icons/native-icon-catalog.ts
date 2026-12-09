import { browser } from 'wxt/browser';
import type { IconNode } from './icon-registry';
import { refreshConnectedIcons, setSvgIconGeometryProvider } from './svg-icon';

const STORAGE_KEY = 'nspNativeIconCatalogV1';
const MAX_BYTES = 1024 * 1024;
const MAX_SPRITE_BYTES = 256 * 1024;
const MAX_SYMBOLS = 400;
const MAX_CATALOGS = 8;
const SVG_NS = 'http://www.w3.org/2000/svg';
const ALLOWED_ELEMENTS = new Set(['symbol', 'path', 'rect', 'circle', 'ellipse']);
const ALLOWED_ATTRIBUTES = new Set(['id', 'viewBox', 'd', 'x', 'y', 'width', 'height', 'cx', 'cy', 'rx', 'ry', 'r', 'fill-rule', 'clip-rule', 'opacity']);

export interface NativeIconCatalogV1 {
  readonly complete: boolean;
  readonly family: string;
  readonly fingerprint: string;
  readonly geometry: Readonly<Record<string, readonly IconNode[]>>;
  readonly lastUsedAt: number;
  readonly version: string;
}

interface NativeIconCatalogStorageArea {
  get(keys?: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
}

/** Serializes the bounded icon-cache mutation behind one auditable owner. */
export class NativeIconCatalogStorageMutationExecutor {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: NativeIconCatalogStorageArea = browser.storage.local as NativeIconCatalogStorageArea,
  ) {}

  replace(catalogs: readonly NativeIconCatalogV1[]): Promise<void> {
    const mutation = this.tail.then(
      () => this.executeNow(catalogs),
      () => this.executeNow(catalogs),
    );
    this.tail = mutation.catch(() => undefined);
    return mutation;
  }

  private async executeNow(catalogs: readonly NativeIconCatalogV1[]): Promise<void> {
    await this.storage.set({ [STORAGE_KEY]: catalogs });
  }
}

let activeCatalogs: NativeIconCatalogV1[] = [];
let nativeIconCatalogStorage: NativeIconCatalogStorageMutationExecutor | undefined;
function getNativeIconCatalogStorage(): NativeIconCatalogStorageMutationExecutor {
  nativeIconCatalogStorage ??= new NativeIconCatalogStorageMutationExecutor();
  return nativeIconCatalogStorage;
}
const listeners = new Set<() => void>();
let revision = 0;
function notify(): void { revision += 1; listeners.forEach((listener) => listener()); }
export function subscribeToNativeIcons(listener: () => void): () => void { listeners.add(listener); return () => listeners.delete(listener); }
export function getNativeIconRevision(): number { return revision; }
export function getNativeIcon(id: string | undefined): readonly IconNode[] | undefined { if (!id) return undefined; return activeCatalogs.map((catalog) => catalog.geometry[id]).find(Boolean); }
setSvgIconGeometryProvider(getNativeIcon);
subscribeToNativeIcons(() => { if (typeof document !== 'undefined') refreshConnectedIcons(); });
function validUrl(raw: string, location: Location): URL | undefined { try { const url = new URL(raw, location.href); return url.protocol === 'https:' && url.host === location.host && /\/assets\//i.test(url.pathname) && /\.svg$/i.test(url.pathname) ? url : undefined; } catch { return undefined; } }
export function discoverNativeSpriteUrls(root: ParentNode, location: Location): readonly string[] { const urls = new Set<string>(); for (const svg of Array.from(root.querySelectorAll<SVGElement>('svg[data-icon]'))) for (const node of Array.from(svg.querySelectorAll<SVGUseElement>('use'))) { const source = (node.getAttribute('href') ?? node.getAttribute('xlink:href') ?? '').split('#', 1)[0]; const url = source && validUrl(source, location); if (url) urls.add(url.href); } return [...urls]; }
function nodeToSafeGeometry(node: Element): IconNode | undefined { const tag = node.localName; if (tag !== 'path' && tag !== 'rect' && tag !== 'circle' && tag !== 'ellipse') return undefined; const attrs: Record<string, string> = {}; for (const attribute of Array.from(node.attributes)) { if (!ALLOWED_ATTRIBUTES.has(attribute.name) || /^on/i.test(attribute.name) || /(?:url\(|:|href)/i.test(attribute.value)) return undefined; attrs[attribute.name] = attribute.value; } return [tag, attrs]; }
/** Strict all-or-nothing parser for current-session NetSuite sprites. */
export function parseNativeIconSprite(source: string): Readonly<Record<string, readonly IconNode[]>> | undefined {
  if (!source || new TextEncoder().encode(source).byteLength > MAX_SPRITE_BYTES || typeof DOMParser === 'undefined') return undefined;
  const document = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (document.querySelector('parsererror') || document.documentElement.namespaceURI !== SVG_NS || document.documentElement.localName !== 'svg') return undefined;
  const all = Array.from(document.documentElement.querySelectorAll('*'));
  if (all.some((node) => !ALLOWED_ELEMENTS.has(node.localName) || Array.from(node.attributes).some((attribute) => !ALLOWED_ATTRIBUTES.has(attribute.name) || /^on/i.test(attribute.name) || /(?:url\(|:|href)/i.test(attribute.value)))) return undefined;
  const symbols = Array.from(document.documentElement.children).filter((node) => node.localName === 'symbol');
  if (!symbols.length || symbols.length > MAX_SYMBOLS) return undefined;
  const geometry: Record<string, readonly IconNode[]> = {};
  for (const symbol of symbols) { const id = symbol.getAttribute('id'); if (!id || !/^[A-Za-z][\w.-]{0,127}$/.test(id) || symbol.getAttribute('viewBox') !== '0 0 24 24' || geometry[id]) return undefined; const nodes = Array.from(symbol.children).map(nodeToSafeGeometry); if (!nodes.length || nodes.some((node) => !node)) return undefined; geometry[id] = Object.freeze(nodes as IconNode[]); }
  return Object.freeze(geometry);
}
async function fingerprint(source: string): Promise<string> { const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source)); return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''); }
function sourceIdentity(url: URL): { family: string; version: string } { const base = url.pathname.split('/').filter(Boolean).at(-1)?.replace(/\.svg$/i, '') ?? 'netsuite'; const safe = base.replace(/[^a-z0-9._-]/gi, '').slice(0, 64) || 'netsuite'; return { family: safe.replace(/[._-]?\d+[._-]?.*$/i, '') || safe, version: safe }; }
function normalizeStored(value: unknown): NativeIconCatalogV1[] { if (!Array.isArray(value)) return []; return value.filter((catalog): catalog is NativeIconCatalogV1 => Boolean(catalog) && typeof catalog === 'object' && typeof (catalog as NativeIconCatalogV1).fingerprint === 'string' && typeof (catalog as NativeIconCatalogV1).family === 'string' && typeof (catalog as NativeIconCatalogV1).version === 'string' && typeof (catalog as NativeIconCatalogV1).lastUsedAt === 'number' && typeof (catalog as NativeIconCatalogV1).geometry === 'object').slice(0, MAX_CATALOGS); }
function evict(catalogs: NativeIconCatalogV1[]): NativeIconCatalogV1[] { const ordered = [...catalogs].sort((a, b) => b.lastUsedAt - a.lastUsedAt).slice(0, MAX_CATALOGS); while (ordered.length && new TextEncoder().encode(JSON.stringify(ordered)).byteLength > MAX_BYTES) ordered.pop(); return ordered; }
export async function preloadNativeIconCatalog(): Promise<void> { try { const stored = await browser.storage.local.get(STORAGE_KEY); activeCatalogs = normalizeStored(stored[STORAGE_KEY]); notify(); } catch { /* Corruption must never disable a RaccoDeck feature. */ } }
export async function discoverAndCacheNativeIcons(root: ParentNode, location: Location, fetcher: typeof fetch = fetch): Promise<void> { for (const rawUrl of discoverNativeSpriteUrls(root, location)) try { const url = new URL(rawUrl); const response = await fetcher(url.href, { credentials: 'same-origin' }); const source = response.ok ? await response.text() : ''; const geometry = parseNativeIconSprite(source); if (!geometry) continue; const identity = sourceIdentity(url); const catalog: NativeIconCatalogV1 = Object.freeze({ complete: true, family: identity.family, fingerprint: await fingerprint(source), geometry, lastUsedAt: Date.now(), version: identity.version }); const next = evict([catalog, ...activeCatalogs.filter((item) => item.fingerprint !== catalog.fingerprint)]); activeCatalogs = next; await getNativeIconCatalogStorage().replace(next); notify(); } catch { /* Retain last valid catalogue. */ } }
