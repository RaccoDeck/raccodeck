import type { JsonPath } from './studio-document';
import { evaluateLogic, parseLogic, type LogicNode } from './studio-expressions';

export type RouteReference = { key: string; path: JsonPath; dynamic: boolean };
export type RoutingRule = { path: JsonPath; label: string; selectors: Record<string, unknown>; lanes: { label: string; refs: RouteReference[] }[] };
export type SectionGroup = { id: string; label: string; paths: JsonPath[] };
export type ConfigurationReference = { path: JsonPath; kind: 'literal' | 'dynamic'; value: string };
export type DependencyGraph = { nodes: { id: string; label: string; inherited: boolean }[]; edges: { from: string; to: string; conditional: boolean; path: JsonPath }[] };

const MOBILE = 'routes/mobile';
const CONDITION_KEYS = new Set(['enable', 'hidden', 'required', 'readonly', 'min', 'max', 'taskCloseFormula']);
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const entries = (value: unknown): [string, unknown][] => isRecord(value) ? Object.entries(value).filter(([key]) => !key.startsWith('//')) : [];
const get = (value: unknown, key: string): unknown => isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;
const literalReference = (value: string): boolean => /^[A-Za-z_$][\w$-]*$/.test(value) && !['true', 'false', 'null'].includes(value);

/** Walk JSON data only; ignore disabled comment keys and bound malformed in-memory input. */
function walk(value: unknown, path: JsonPath, visit: (child: unknown, childPath: JsonPath) => void): void {
  const seen = new Set<object>();
  let remaining = 100_000;
  const descend = (current: unknown, currentPath: JsonPath) => {
    if (--remaining < 0 || currentPath.length > 128) return;
    visit(current, currentPath);
    if (current === null || typeof current !== 'object' || seen.has(current)) return;
    seen.add(current);
    if (Array.isArray(current)) current.forEach((child, index) => descend(child, [...currentPath, index]));
    else entries(current).forEach(([key, child]) => descend(child, [...currentPath, key]));
  };
  descend(value, path);
}

function routeCollections(value: unknown): { path: JsonPath; value: unknown[] }[] {
  const result: { path: JsonPath; value: unknown[] }[] = [];
  const article = get(get(get(value, MOBILE), 'event'), 'article');
  for (const [key, record] of entries(article)) {
    const resources = get(record, 'resources');
    if (Array.isArray(resources)) result.push({ path: [MOBILE, 'event', 'article', key, 'resources'], value: resources });
  }
  return result;
}

// Group labels and fallback descriptions are host-neutral metadata; hosts localize by group id.
export function sectionGroups(value: unknown): SectionGroup[] {
  if (!isRecord(value)) return [];
  const groups: SectionGroup[] = [
    { id: 'mobile', label: 'Mobile', paths: [] },
    { id: 'routing', label: 'Routing', paths: [] },
    { id: 'conditions', label: 'Conditions', paths: [] },
    { id: 'models', label: 'Models and assets', paths: [] },
    { id: 'maintenance', label: 'Maintenance', paths: [] },
    { id: 'billing', label: 'Billing and closing', paths: [] },
    { id: 'dispatch', label: 'Dispatch', paths: [] },
    { id: 'reports', label: 'Reports and notifications', paths: [] },
    { id: 'setup', label: 'Setup', paths: [] },
    { id: 'other', label: 'Other sections', paths: [] },
  ];
  const add = (id: string, path: JsonPath) => groups.find(group => group.id === id)!.paths.push(path);
  for (const key of Object.keys(value)) {
    let group = 'other';
    if (key === MOBILE) group = 'mobile';
    else if (key.startsWith('models/') || key === 'asset') group = 'models';
    else if (key === 'program' || key === 'recurrence') group = 'maintenance';
    else if (['billing', 'status', 'accounting'].includes(key)) group = 'billing';
    else if (key === 'routes/scheduler' || key === 'views/schedule') group = 'dispatch';
    else if (key === 'notification' || key.startsWith('report') || key.startsWith('views/')) group = 'reports';
    else if (['config', 'dependencies', 'script'].includes(key)) group = 'setup';
    add(group, [key]);
  }
  for (const collection of routeCollections(value)) add('routing', collection.path);
  walk(value, [], (child, path) => {
    if (CONDITION_KEYS.has(String(path.at(-1))) && (typeof child === 'string' || path.at(-1) === 'enable')) add('conditions', path);
  });
  return groups.filter(group => group.paths.length > 0);
}

export function describeNode(path: JsonPath, value: unknown): string {
  for (const key of ['label', '//', 'comment']) {
    const label = get(value, key);
    if (typeof label === 'string' && label.trim() && !/\$\{|\bformula\w*(?:\[\])?:|<[^>]*>/i.test(label)) return label.trim();
  }
  return typeof path.at(-1) === 'number' ? `#${Number(path.at(-1)) + 1}` : String(path.at(-1) ?? 'Configuration');
}

function stringReferences(value: unknown, path: JsonPath): RouteReference[] {
  if (typeof value === 'string') return [{ key: value, path, dynamic: !literalReference(value) }];
  if (Array.isArray(value)) return value.flatMap((child, index) => stringReferences(child, [...path, index]));
  return [];
}

function resourceLanes(value: unknown, path: JsonPath): RoutingRule['lanes'] {
  if (Array.isArray(value) || typeof value === 'string') return [{ label: 'resources', refs: stringReferences(value, path) }];
  const lanes: RoutingRule['lanes'] = [];
  for (const [key, lane] of entries(value)) {
    if (/^parent\d*$/.test(key) || key === 'resources') {
      lanes.push({ label: key, refs: stringReferences(lane, [...path, key]) });
    } else if (/^child\d*$/.test(key) && isRecord(lane)) {
      const refs: RouteReference[] = [];
      const map = get(lane, 'map');
      const maps = Array.isArray(map) ? map.map((item, index) => ({ item, path: [...path, key, 'map', index] }))
        : [{ item: map, path: [...path, key, 'map'] }];
      for (const entry of maps) {
        const id = get(entry.item, 'id');
        // Child maps are record expressions, even when the source is a single field name.
        if (typeof id === 'string') refs.push({ key: id, path: [...entry.path, 'id'], dynamic: true });
      }
      lanes.push({ label: key, refs });
    }
  }
  return lanes;
}

export function routingRules(value: unknown): RoutingRule[] {
  return routeCollections(value).flatMap(collection => collection.value.flatMap((rule, index) => {
    if (!isRecord(rule)) return [];
    const path = [...collection.path, index];
    const selectors = Object.fromEntries(entries(rule).filter(([key]) => key !== 'resources' && key !== 'label' && key !== 'comment'));
    return [{ path, label: describeNode(path, rule), selectors, lanes: resourceLanes(get(rule, 'resources'), [...path, 'resources']) }];
  }));
}

function enableReferences(value: unknown): { owner: string; path: JsonPath; value: string }[] {
  const result: { owner: string; path: JsonPath; value: string }[] = [];
  for (const [key, tab] of entries(get(value, MOBILE))) {
    walk(tab, [MOBILE, key], (child, path) => {
      if (path.at(-1) !== 'enable') return;
      for (const reference of stringReferences(child, path)) result.push({ owner: key, path: reference.path, value: reference.key });
    });
  }
  return result;
}

export function referencesTo(value: unknown, key: string): ConfigurationReference[] {
  if (!key) return [];
  const references: ConfigurationReference[] = [];
  const paths = new Set<string>();
  const keyPattern = new RegExp(`(^|[^A-Za-z0-9_$])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^A-Za-z0-9_$])`);
  const add = (reference: RouteReference) => {
    const matches = reference.dynamic ? keyPattern.test(reference.key) : reference.key === key;
    const pathId = JSON.stringify(reference.path);
    if (matches && !paths.has(pathId)) {
      paths.add(pathId);
      references.push({ path: reference.path, kind: reference.dynamic ? 'dynamic' : 'literal', value: reference.key });
    }
  };
  for (const rule of routingRules(value)) {
    rule.lanes.flatMap(lane => lane.refs).forEach(add);
    // Parent expressions of generated child nodes are references too, but remain source-only.
    const source = rule.path.reduce<unknown>((child, part) => Array.isArray(child) && typeof part === 'number' ? child[part] : get(child, String(part)), value);
    walk(get(source, 'resources'), [...rule.path, 'resources'], (child, path) => {
      if (typeof child === 'string' && path.includes('map') && path.at(-1) === 'parent') add({ key: child, path, dynamic: true });
    });
  }
  for (const reference of enableReferences(value)) add({ key: reference.value, path: reference.path, dynamic: !literalReference(reference.value) });
  return references;
}

/** Conservative review candidates for any renamed identifier; never a rewrite rule. */
export function dynamicReferencesTo(value: unknown, key: string): ConfigurationReference[] {
  if (!key) return [];
  const references: ConfigurationReference[] = [];
  const token = new RegExp(`(^|[^A-Za-z0-9_$])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^A-Za-z0-9_$])`);
  walk(value, [], (child, path) => {
    if (typeof child !== 'string' || !token.test(child)) return;
    const expressionLike = /\$\{|\bformula\w*(?:\[\])?:|\bselect\b|[A-Za-z_$][\w$]*\s*\(|<[A-Za-z]/i.test(child)
      || CONDITION_KEYS.has(String(path.at(-1))) && /[.!<>=&|?:]/.test(child);
    if (expressionLike) references.push({ path, kind: 'dynamic', value: child });
  });
  return references;
}

/** Find only possible string results. Comparison operands and context references are not tab dependencies. */
function dependencyOutputs(node: LogicNode): { key: string; conditional: boolean }[] {
  const resolved = evaluateLogic(node, {});
  if (resolved.resolved) return typeof resolved.value === 'string' && literalReference(resolved.value)
    ? [{ key: resolved.value, conditional: false }] : [];
  const unknown = Symbol('sample value');
  type PossibleValue = string | number | boolean | null | typeof unknown;
  const mayBeTruthy = (result: PossibleValue) => result === unknown || Boolean(result);
  const mayBeFalsy = (result: PossibleValue) => result === unknown || !result;
  const possible = (current: LogicNode): Set<PossibleValue> => {
    const constant = evaluateLogic(current, {});
    if (constant.resolved) return new Set([constant.value as Exclude<PossibleValue, symbol>]);
    switch (current.kind) {
      case 'literal': return new Set([current.value]);
      case 'reference': return new Set([unknown]);
      case 'compare': case 'not': return new Set([true, false]);
      case 'branch': {
        const tests = [...possible(current.test)];
        return new Set([
          ...(tests.some(mayBeTruthy) ? possible(current.yes) : []),
          ...(tests.some(mayBeFalsy) ? possible(current.no) : []),
        ]);
      }
      case 'group': {
        let outputs = possible(current.children[0]);
        for (const child of current.children.slice(1)) {
          const next = new Set<PossibleValue>();
          let needsRight = false;
          for (const output of outputs) {
            const shortCircuits = current.operator === '&&' ? mayBeFalsy(output) : mayBeTruthy(output);
            const continues = current.operator === '&&' ? mayBeTruthy(output) : mayBeFalsy(output);
            if (shortCircuits) next.add(output);
            if (continues) needsRight = true;
          }
          if (needsRight) for (const output of possible(child)) next.add(output);
          outputs = next;
        }
        return outputs;
      }
    }
  };
  return [...possible(node)].filter((result): result is string => typeof result === 'string' && literalReference(result))
    .map(key => ({ key, conditional: true }));
}

export function buildDependencyGraph(value: unknown): DependencyGraph {
  const nodes = new Map<string, DependencyGraph['nodes'][number]>();
  const edges: DependencyGraph['edges'] = [];
  for (const [key, tab] of entries(get(value, MOBILE))) {
    if (isRecord(tab)) nodes.set(key, { id: key, label: describeNode([MOBILE, key], tab), inherited: false });
  }
  const ensureNode = (key: string) => {
    if (!nodes.has(key)) nodes.set(key, { id: key, label: key, inherited: true });
  };
  for (const reference of routingRules(value).flatMap(rule => rule.lanes.flatMap(lane => lane.refs))) {
    if (!reference.dynamic) ensureNode(reference.key);
  }
  for (const reference of enableReferences(value)) {
    let outputs = literalReference(reference.value) ? [{ key: reference.value, conditional: false }] : [];
    if (!outputs.length) {
      const parsed = parseLogic(reference.value);
      if (parsed.supported && parsed.node) outputs = dependencyOutputs(parsed.node);
    }
    const seen = new Set<string>();
    for (const output of outputs) {
      if (seen.has(output.key)) continue;
      seen.add(output.key);
      ensureNode(output.key);
      edges.push({ from: output.key, to: reference.owner, conditional: output.conditional, path: reference.path });
    }
  }
  return { nodes: [...nodes.values()], edges };
}
