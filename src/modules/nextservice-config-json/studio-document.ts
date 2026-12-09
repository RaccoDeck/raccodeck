import { parseExpressionAt, type Node } from 'acorn';

// Localization exception: parser/edit diagnostics are technical English messages,
// like native JSON.parse errors. Both hosts localize their surrounding controls;
// this portable engine deliberately has no browser, locale-storage or UI imports.

export type JsonPath = (string | number)[];
export interface FsmDiagnostic { message: string; offset?: number; }
export interface FsmSourceNode {
  path: JsonPath;
  start: number;
  end: number;
  keyStart?: number;
  keyEnd?: number;
}
export interface FsmParsedDocument {
  valid: boolean;
  value: unknown;
  diagnostics: FsmDiagnostic[];
  nodes: Map<string, FsmSourceNode>;
}
export interface FsmSemanticChange {
  path: JsonPath;
  kind: 'added' | 'removed' | 'changed' | 'reordered';
  before?: unknown;
  after?: unknown;
}
export interface FsmTextChange { kind: 'equal' | 'added' | 'removed'; text: string; }

const MAX_SOURCE_CHARACTERS = 5_000_000;
const MAX_DEPTH = 200;
const MAX_NODES = 100_000;
const MAX_HISTORY = 100;
const MAX_HISTORY_CHARACTERS = 20_000_000;
const MAX_DIFF_CELLS = 1_000_000;
const own = (value: object, key: PropertyKey): boolean => Object.prototype.hasOwnProperty.call(value, key);
export const pathKey = (path: JsonPath): string => JSON.stringify(path);

interface SyntaxNode extends Node {
  properties?: { key: Node; value: SyntaxNode }[];
  elements?: SyntaxNode[];
}

function depthDiagnostic(source: string): FsmDiagnostic | undefined {
  let depth = 0;
  let string = false;
  let escaped = false;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (string) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') string = false;
    } else if (character === '"') string = true;
    else if (character === '{' || character === '[') {
      if (++depth > MAX_DEPTH) return { message: `The document exceeds the supported nesting depth of ${MAX_DEPTH}.`, offset: index };
    } else if (character === '}' || character === ']') depth--;
  }
  return undefined;
}

function freezeJsonValue(value: unknown): void {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freezeJsonValue(child);
  Object.freeze(value);
}

/** Strict JSON owns validity; Acorn only supplies inert source offsets. Nothing is executed. */
export function parseFsmDocument(source: string): FsmParsedDocument {
  const result: FsmParsedDocument = { valid: false, value: undefined, diagnostics: [], nodes: new Map() };
  if (source.length > MAX_SOURCE_CHARACTERS) {
    result.diagnostics.push({ message: `The document exceeds the supported size of ${MAX_SOURCE_CHARACTERS.toLocaleString('en-US')} characters. Source remains available for recovery.` });
    return result;
  }
  try {
    result.value = JSON.parse(source) as unknown;
    if (!result.value || typeof result.value !== 'object' || Array.isArray(result.value)) {
      result.diagnostics.push({ message: 'The configuration JSON root must be an object.' });
      return result;
    }
    const depth = depthDiagnostic(source);
    if (depth) { result.diagnostics.push(depth); return result; }
    const syntax = parseExpressionAt(source, source.search(/\S/), { ecmaVersion: 2024 }) as SyntaxNode;
    let visitedNodes = 0;
    const visit = (node: SyntaxNode, path: JsonPath, key?: Node): void => {
      if (++visitedNodes > MAX_NODES) throw new Error(`The document exceeds the supported node count of ${MAX_NODES}.`);
      result.nodes.set(pathKey(path), { path, start: node.start, end: node.end, ...(key ? { keyStart: key.start, keyEnd: key.end } : {}) });
      if (node.type === 'ObjectExpression') {
        const keys = new Set<string>();
        for (const property of node.properties ?? []) {
          const name = JSON.parse(source.slice(property.key.start, property.key.end)) as string;
          if (keys.has(name)) {
            if (result.diagnostics.length >= 100) throw new Error('Too many duplicate keys to display individually. Resolve duplicate properties in Source before visual editing.');
            result.diagnostics.push({ message: `Duplicate key ${JSON.stringify(name)}. Resolve it in Source before visual editing.`, offset: property.key.start });
          }
          keys.add(name);
          visit(property.value, [...path, name], property.key);
        }
      } else if (node.type === 'ArrayExpression') {
        (node.elements ?? []).forEach((element, index) => visit(element, [...path, index]));
      }
    };
    visit(syntax, []);
    result.valid = result.diagnostics.length === 0;
    freezeJsonValue(result.value);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The configuration JSON is invalid.';
    const offset = error && typeof error === 'object' && 'pos' in error && typeof error.pos === 'number'
      ? error.pos : Number(message.match(/position (\d+)/)?.[1]);
    result.diagnostics.push({
      message: /Redefinition of __proto__/i.test(message) ? 'Duplicate key "__proto__". Resolve it in Source before visual editing.' : message,
      ...(Number.isFinite(offset) ? { offset } : {}),
    });
    result.nodes.clear();
  }
  return result;
}

function getPathValue(root: unknown, path: JsonPath): unknown {
  let value = root;
  for (const part of path) {
    if (!value || typeof value !== 'object' || !own(value, part)) throw new Error('The selected JSON path no longer exists.');
    value = (value as Record<string | number, unknown>)[part];
  }
  return value;
}

function serializeJsonValue(value: unknown): string {
  const active = new Set<object>();
  let count = 0;
  const inspect = (item: unknown, depth: number): void => {
    if (++count > MAX_NODES) throw new Error('The replacement exceeds the supported node count.');
    if (depth > MAX_DEPTH) throw new Error('The replacement exceeds the supported nesting depth.');
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return;
    if (typeof item === 'number' && Number.isFinite(item)) return;
    if (!item || typeof item !== 'object') throw new Error('Use a JSON value: object, array, string, finite number, boolean or null.');
    if (active.has(item)) throw new Error('Circular values cannot be stored as JSON.');
    if (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) throw new Error('Use plain JSON objects.');
    active.add(item);
    if (Array.isArray(item)) {
      if (Reflect.ownKeys(item).some((key) => key !== 'length' && (typeof key !== 'string' || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= item.length))) {
        throw new Error('Use JSON arrays without extra properties or custom serialization.');
      }
      for (let index = 0; index < item.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(item, index);
        if (!descriptor || !('value' in descriptor)) throw new Error('Sparse arrays and accessors cannot be stored as JSON.');
        inspect(descriptor.value, depth + 1);
      }
    } else {
      for (const key of Reflect.ownKeys(item)) {
        const descriptor = Object.getOwnPropertyDescriptor(item, key)!;
        if (typeof key !== 'string' || !('value' in descriptor) || !descriptor.enumerable) throw new Error('Use enumerable JSON properties without accessors.');
        inspect(descriptor.value, depth + 1);
      }
    }
    active.delete(item);
  };
  inspect(value, 0);
  const serialized = JSON.stringify(value);
  if (serialized.length > MAX_SOURCE_CHARACTERS) throw new Error('The replacement exceeds the supported document size.');
  return serialized;
}

/** Decimal normalization compares JSON numbers without IEEE-754 rounding. */
function numberIdentity(raw: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match) return raw;
  const exponentText = (match[4] ?? '0').replace(/^([+-]?)0+(?=\d)/, '$1');
  // Extremely long exponent strings stay conservatively distinct without a costly bigint allocation.
  if (exponentText.replace(/^[+-]/, '').length > 10) return raw;
  let digits = (match[2] + (match[3] ?? '')).replace(/^0+/, '');
  if (!digits) return '0';
  let exponent = Number(exponentText) - (match[3]?.length ?? 0);
  const trailing = digits.match(/0+$/)?.[0].length ?? 0;
  if (trailing) { digits = digits.slice(0, -trailing); exponent += trailing; }
  return match[1] + digits + 'e' + exponent;
}

function childIndex(parsed: FsmParsedDocument): Map<string, FsmSourceNode[]> {
  const index = new Map<string, FsmSourceNode[]>();
  for (const node of parsed.nodes.values()) {
    if (!node.path.length) continue;
    const key = pathKey(node.path.slice(0, -1));
    const siblings = index.get(key) ?? [];
    siblings.push(node);
    index.set(key, siblings);
  }
  return index;
}

function sourceIdentity(parsed: FsmParsedDocument, source: string, path: JsonPath, index: Map<string, FsmSourceNode[]>): string {
  const node = parsed.nodes.get(pathKey(path))!;
  const raw = source.slice(node.start, node.end);
  if (raw[0] === '[' || raw[0] === '{') {
    const object = raw[0] === '{';
    return raw[0] + (index.get(pathKey(path)) ?? []).map((child) =>
      (object ? JSON.stringify(child.path[child.path.length - 1]) + ':' : '') + sourceIdentity(parsed, source, child.path, index),
    ).join(',') + (object ? '}' : ']');
  }
  if (raw[0] === '"') return JSON.stringify(JSON.parse(raw));
  return /^-?\d/.test(raw) ? numberIdentity(raw) : raw;
}

interface CollectionParts {
  node: FsmSourceNode;
  children: FsmSourceNode[];
  members: string[];
  separators: string[];
  prefix: string;
  suffix: string;
  object: boolean;
}

export class FsmDocument {
  private currentSource: string;
  private backupSource: string;
  private parsed: FsmParsedDocument;
  private previous: string[] = [];
  private following: string[] = [];
  private currentRevision = 0;

  constructor(source: string, originalSource = source) {
    this.currentSource = source;
    this.backupSource = originalSource;
    this.parsed = parseFsmDocument(source);
  }
  get source(): string { return this.currentSource; }
  get originalSource(): string { return this.backupSource; }
  get valid(): boolean { return this.parsed.valid; }
  get value(): unknown { return this.parsed.value; }
  get diagnostics(): FsmDiagnostic[] { return this.parsed.diagnostics; }
  get revision(): number { return this.currentRevision; }
  get canUndo(): boolean { return this.previous.length > 0; }
  get canRedo(): boolean { return this.following.length > 0; }

  private load(source: string): void {
    this.currentSource = source;
    this.parsed = parseFsmDocument(source);
    this.currentRevision++;
  }
  private boundHistory(history: string[]): void {
    let characters = history.reduce((total, source) => total + source.length, 0);
    while (history.length > MAX_HISTORY || characters > MAX_HISTORY_CHARACTERS) characters -= history.shift()!.length;
  }
  setSource(source: string): void {
    if (source === this.currentSource) return;
    this.previous.push(this.currentSource);
    this.boundHistory(this.previous);
    this.following = [];
    this.load(source);
  }
  undo(): void {
    if (!this.canUndo) return;
    this.following.push(this.currentSource);
    this.boundHistory(this.following);
    this.load(this.previous.pop()!);
  }
  redo(): void {
    if (!this.canRedo) return;
    this.previous.push(this.currentSource);
    this.boundHistory(this.previous);
    this.load(this.following.pop()!);
  }
  reset(source: string, originalSource = source): void {
    this.previous = [];
    this.following = [];
    this.backupSource = originalSource;
    this.load(source);
  }
  markBaseline(): void { this.backupSource = this.currentSource; }

  private node(path: JsonPath): FsmSourceNode {
    if (!this.valid) throw new Error('Resolve the Source diagnostics before visual editing.');
    const node = this.parsed.nodes.get(pathKey(path));
    if (!node) throw new Error('The selected JSON path no longer exists.');
    return node;
  }
  private apply(start: number, end: number, replacement: string): void {
    const next = this.currentSource.slice(0, start) + replacement + this.currentSource.slice(end);
    const parsed = parseFsmDocument(next);
    if (!parsed.valid) throw new Error(parsed.diagnostics[0]?.message ?? 'The change would produce invalid configuration JSON.');
    this.setSource(next);
  }
  replace(path: JsonPath, value: unknown): void {
    const node = this.node(path);
    const replacement = serializeJsonValue(value);
    const wrapper = '{"replacement":' + replacement + '}';
    const candidate = parseFsmDocument(wrapper);
    if (!candidate.valid) throw new Error(candidate.diagnostics[0]?.message ?? 'Invalid replacement.');
    if (sourceIdentity(this.parsed, this.source, path, childIndex(this.parsed))
      === sourceIdentity(candidate, wrapper, ['replacement'], childIndex(candidate))) return;
    this.apply(node.start, node.end, replacement);
  }
  private collection(path: JsonPath): CollectionParts {
    const node = this.node(path);
    const value = getPathValue(this.value, path);
    if (!value || typeof value !== 'object') throw new Error('Select an object or array to edit its members.');
    const children = [...this.parsed.nodes.values()].filter((child) => child.path.length === path.length + 1
      && path.every((part, index) => child.path[index] === part)).sort((left, right) => left.start - right.start);
    const start = (child: FsmSourceNode): number => child.keyStart ?? child.start;
    const inner = this.currentSource.slice(node.start + 1, node.end - 1);
    return {
      node, children, object: !Array.isArray(value),
      members: children.map((child) => this.currentSource.slice(start(child), child.end)),
      separators: children.slice(1).map((child, index) => this.currentSource.slice(children[index].end, start(child))),
      prefix: children.length ? this.currentSource.slice(node.start + 1, start(children[0])) : inner,
      suffix: children.length ? this.currentSource.slice(children[children.length - 1].end, node.end - 1) : '',
    };
  }
  private writeCollection(parts: CollectionParts, members: string[]): void {
    const separator = parts.separators[0] ?? (/[\r\n]/.test(parts.prefix) ? ',' + parts.prefix : ', ');
    let contents = parts.prefix;
    members.forEach((member, index) => { contents += (index ? parts.separators[index - 1] ?? separator : '') + member; });
    contents += parts.suffix;
    this.apply(parts.node.start + 1, parts.node.end - 1, contents);
  }
  private position(index: number, length: number, allowEnd: boolean): void {
    if (!Number.isSafeInteger(index) || index < 0 || index >= length + (allowEnd ? 1 : 0)) throw new Error('Choose an index within the selected collection.');
  }
  private requireNewKey(parts: CollectionParts, key: string): void {
    if (parts.children.some((child) => child.path[child.path.length - 1] === key)) throw new Error(`The key ${JSON.stringify(key)} already exists.`);
  }
  insert(parentPath: JsonPath, key: string | number, value: unknown, index?: number): void {
    const parts = this.collection(parentPath);
    const serialized = serializeJsonValue(value);
    let member = serialized;
    const insertion = index ?? (parts.object ? parts.members.length : Number(key));
    if (parts.object) {
      if (typeof key !== 'string') throw new Error('Object members require a string key.');
      this.requireNewKey(parts, key);
      const first = parts.children[0];
      const colon = first?.keyEnd !== undefined ? this.source.slice(first.keyEnd, first.start) : ': ';
      member = JSON.stringify(key) + colon + serialized;
    } else if (typeof key !== 'number') throw new Error('Array members require a numeric index.');
    this.position(insertion, parts.members.length, true);
    parts.members.splice(insertion, 0, member);
    this.writeCollection(parts, parts.members);
  }
  remove(path: JsonPath): void {
    const node = this.node(path);
    if (!path.length) throw new Error('The configuration root cannot be removed.');
    const parts = this.collection(path.slice(0, -1));
    parts.members.splice(parts.children.findIndex((child) => child.start === node.start), 1);
    this.writeCollection(parts, parts.members);
  }
  rename(path: JsonPath, newKey: string): void {
    const node = this.node(path);
    if (typeof newKey !== 'string' || node.keyStart === undefined || node.keyEnd === undefined) throw new Error('Only object property names can be renamed.');
    if (path[path.length - 1] === newKey) return;
    this.requireNewKey(this.collection(path.slice(0, -1)), newKey);
    this.apply(node.keyStart, node.keyEnd, JSON.stringify(newKey));
  }
  move(path: JsonPath, toIndex: number): void {
    const node = this.node(path);
    if (!path.length) throw new Error('The configuration root cannot be reordered.');
    const parts = this.collection(path.slice(0, -1));
    this.position(toIndex, parts.members.length, false);
    const from = parts.children.findIndex((child) => child.start === node.start);
    if (from === toIndex) return;
    const member = parts.members.splice(from, 1)[0];
    parts.members.splice(toIndex, 0, member);
    this.writeCollection(parts, parts.members);
  }
  duplicate(path: JsonPath, newKey?: string): void {
    const node = this.node(path);
    if (!path.length) throw new Error('Select a member to duplicate, not the configuration root.');
    const parts = this.collection(path.slice(0, -1));
    const from = parts.children.findIndex((child) => child.start === node.start);
    let member = parts.members[from];
    if (parts.object) {
      let key = newKey;
      if (key === undefined) {
        const base = String(path[path.length - 1]) + '_copy';
        key = base;
        let suffix = 2;
        while (parts.children.some((child) => child.path[child.path.length - 1] === key)) key = base + suffix++;
      }
      this.requireNewKey(parts, key);
      member = JSON.stringify(key) + this.source.slice(node.keyEnd!, node.end);
    } else if (newKey !== undefined) throw new Error('Array duplicates do not have property names.');
    parts.members.splice(from + 1, 0, member);
    this.writeCollection(parts, parts.members);
  }
}

/** Detailed semantic review is independent of formatting and never accepts ambiguous drafts. */
export function semanticChanges(before: string, after: string): FsmSemanticChange[] {
  const left = parseFsmDocument(before);
  const right = parseFsmDocument(after);
  if (!left.valid || !right.valid) throw new Error('Both versions must be valid, unambiguous JSON objects for semantic review.');
  const changes: FsmSemanticChange[] = [];
  const leftIndex = childIndex(left);
  const rightIndex = childIndex(right);
  const visit = (a: unknown, b: unknown, path: JsonPath): void => {
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) {
      if (typeof a === 'number' && typeof b === 'number') {
        if (sourceIdentity(left, before, path, leftIndex) === sourceIdentity(right, after, path, rightIndex)) return;
      } else if (Object.is(a, b)) return;
      changes.push({ path, kind: 'changed', before: a, after: b });
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length === b.length) {
        const aIdentities = a.map((_item, index) => sourceIdentity(left, before, [...path, index], leftIndex));
        const bIdentities = b.map((_item, index) => sourceIdentity(right, after, [...path, index], rightIndex));
        if (aIdentities.every((identity, index) => identity === bIdentities[index])) return;
        const counts = new Map<string, number>();
        for (const key of aIdentities) counts.set(key, (counts.get(key) ?? 0) + 1);
        const reordered = bIdentities.every((key) => { const count = counts.get(key) ?? 0; counts.set(key, count - 1); return count > 0; });
        if (reordered) { changes.push({ path, kind: 'reordered', before: a, after: b }); return; }
      }
      for (let index = 0; index < Math.max(a.length, b.length); index++) {
        if (index >= a.length) changes.push({ path: [...path, index], kind: 'added', after: b[index] });
        else if (index >= b.length) changes.push({ path: [...path, index], kind: 'removed', before: a[index] });
        else visit(a[index], b[index], [...path, index]);
      }
      return;
    }
    const aObject = a as Record<string, unknown>;
    const bObject = b as Record<string, unknown>;
    const aKeys = (leftIndex.get(pathKey(path)) ?? []).map((node) => String(node.path[node.path.length - 1]));
    const bKeys = (rightIndex.get(pathKey(path)) ?? []).map((node) => String(node.path[node.path.length - 1]));
    if (aKeys.length === bKeys.length && aKeys.every((key) => own(bObject, key)) && aKeys.some((key, index) => key !== bKeys[index])) {
      changes.push({ path, kind: 'reordered', before: aKeys, after: bKeys });
    }
    for (const key of aKeys) {
      if (!own(bObject, key)) changes.push({ path: [...path, key], kind: 'removed', before: aObject[key] });
      else visit(aObject[key], bObject[key], [...path, key]);
    }
    for (const key of bKeys) if (!own(aObject, key)) changes.push({ path: [...path, key], kind: 'added', after: bObject[key] });
  };
  visit(left.value, right.value, []);
  return changes;
}

/** LCS is bounded; oversized changed regions remain complete removal/addition blocks. */
export function textDiff(before: string, after: string): FsmTextChange[] {
  if (before === after) return before ? [{ kind: 'equal', text: before }] : [];
  if (before.length + after.length > MAX_SOURCE_CHARACTERS * 2) {
    return [...(before ? [{ kind: 'removed' as const, text: before }] : []), ...(after ? [{ kind: 'added' as const, text: after }] : [])];
  }
  const lines = (source: string): string[] => source.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
  const left = lines(before);
  const right = lines(after);
  const result: FsmTextChange[] = [];
  const append = (kind: FsmTextChange['kind'], text: string): void => {
    if (!text) return;
    const previous = result[result.length - 1];
    if (previous?.kind === kind) previous.text += text;
    else result.push({ kind, text });
  };
  let start = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) append('equal', left[start++]);
  let aEnd = left.length;
  let bEnd = right.length;
  while (aEnd > start && bEnd > start && left[aEnd - 1] === right[bEnd - 1]) { aEnd--; bEnd--; }
  const aLength = aEnd - start;
  const bLength = bEnd - start;
  if (!aLength || !bLength || (aLength + 1) * (bLength + 1) > MAX_DIFF_CELLS) {
    append('removed', left.slice(start, aEnd).join(''));
    append('added', right.slice(start, bEnd).join(''));
  } else {
    const width = bLength + 1;
    const table = new Uint32Array((aLength + 1) * width);
    for (let a = aLength - 1; a >= 0; a--) for (let b = bLength - 1; b >= 0; b--) {
      table[a * width + b] = left[start + a] === right[start + b] ? table[(a + 1) * width + b + 1] + 1
        : Math.max(table[(a + 1) * width + b], table[a * width + b + 1]);
    }
    let a = 0;
    let b = 0;
    while (a < aLength || b < bLength) {
      if (a < aLength && b < bLength && left[start + a] === right[start + b]) { append('equal', left[start + a++]); b++; }
      else if (a < aLength && (b >= bLength || table[(a + 1) * width + b] >= table[a * width + b + 1])) append('removed', left[start + a++]);
      else append('added', right[start + b++]);
    }
  }
  append('equal', left.slice(aEnd).join(''));
  return result;
}
