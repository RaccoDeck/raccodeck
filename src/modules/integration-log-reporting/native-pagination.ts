import { readNativeMachineEnvelope } from './native-machine-response';

/** Pagination declarations are data only. Never evaluate or attach fetched markup. */
export interface NativePagination {
  indexes: number[];
  selected?: number;
  status: 'absent' | 'recognized' | 'invalid';
}

interface Token { kind: 'word' | 'string' | 'symbol' | 'opaque'; value: string }
interface Declaration {
  scope: 'target' | 'other' | 'unknown';
  realm?: 'parent' | 'window';
  phase: 'bound' | 'disabled' | 'cleared' | 'options' | 'closed';
  indexes: number[];
  selected: number[];
  invalid: boolean;
}

const MACHINE_NAMES = ['soaplog', 'restwslog', 'restletlog', 'mcpwslog'];

// This lexer only distinguishes literals from code. It is deliberately not a
// JavaScript interpreter; expressions, wrappers and unsupported escapes in
// identity/index arguments never acquire the meaning of a literal declaration.
function statements(source: string): Token[][] {
  const result: Token[][] = [];
  let current: Token[] = [];
  for (let index = 0; index < source.length;) {
    const character = source[index];
    if (/\s/.test(character)) { index += 1; continue; }
    if (source.startsWith('//', index) || source.startsWith('<!--', index)) {
      const end = source.indexOf('\n', index);
      index = end < 0 ? source.length : end + 1;
      continue;
    }
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2);
      if (end < 0) { current.push({ kind: 'opaque', value: source.slice(index) }); break; }
      index = end + 2;
      continue;
    }
    if (character === '"' || character === "'" || character === '`') {
      const start = ++index;
      let closed = false;
      let valid = character !== '`';
      while (index < source.length) {
        if (source[index] === '\\') { index += 2; continue; }
        if (source[index] === character) { closed = true; break; }
        if (/\r|\n/.test(source[index]) && character !== '`') valid = false;
        index += 1;
      }
      current.push({ kind: closed && valid ? 'string' : 'opaque', value: source.slice(start, index) });
      if (closed) index += 1;
      continue;
    }
    if (/[\w$]/.test(character)) {
      const start = index++;
      while (index < source.length && /[\w$]/.test(source[index])) index += 1;
      current.push({ kind: 'word', value: source.slice(start, index) });
      continue;
    }
    index += 1;
    if (character === ';') { if (current.length) result.push(current); current = []; }
    else current.push({ kind: 'symbol', value: character });
  }
  if (current.length) result.push(current);
  return result;
}

function matches(tokens: readonly Token[], expected: string): boolean {
  const values = expected.match(/[\w$]+|[^\s]/g) || [];
  return tokens.length === values.length && tokens.every((token, index) =>
    token.kind !== 'string' && token.kind !== 'opaque' && token.value === values[index]);
}

function literal(tokens: readonly Token[] | undefined): string | undefined {
  return tokens?.length === 1 && tokens[0].kind === 'string' ? tokens[0].value : undefined;
}

function argumentsOf(tokens: readonly Token[], start: number): Token[][] | undefined {
  if (tokens[start]?.value !== '(' || tokens.at(-1)?.value !== ')') return undefined;
  const args: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens.slice(start + 1, -1)) {
    if (token.kind === 'symbol') {
      if ('([{'.includes(token.value)) depth += 1;
      if (')]}'.includes(token.value)) depth -= 1;
      if (depth < 0) return undefined;
      if (token.value === ',' && depth === 0) { args.push([]); continue; }
    }
    args[args.length - 1].push(token);
  }
  return depth === 0 ? args : undefined;
}

function pageIndex(value: string | undefined): number | undefined {
  if (value === undefined || !/^(?:0|[1-9]\d*)$/.test(value)) return undefined;
  const index = Number(value);
  return Number.isSafeInteger(index) && index >= 0 ? index : undefined;
}

function finish(declaration: Declaration): NativePagination | undefined {
  if (declaration.scope === 'other') return undefined;
  const invalid = declaration.scope === 'unknown' || declaration.invalid
    || declaration.phase !== 'closed' || !declaration.indexes.length
    || new Set(declaration.indexes).size !== declaration.indexes.length
    || declaration.selected.length > 1;
  return {
    indexes: [...new Set(declaration.indexes)],
    ...(declaration.selected.length === 1 ? { selected: declaration.selected[0] } : {}),
    status: invalid ? 'invalid' : 'recognized',
  };
}

function scriptPagination(source: string, machine: string): NativePagination[] {
  const results: NativePagination[] = [];
  const blocks: boolean[] = [];
  let unmatchedBlock = false;
  let active: Declaration | undefined;
  const flush = () => { if (active) { const item = finish(active); if (item) results.push(item); } };
  for (const statement of statements(source)) {
    const bindingIndex = statement.findIndex((token) => token.kind === 'word' && token.value === 'getFormElementViaFormName');
    let supportedContext = !unmatchedBlock && blocks.every(Boolean) && blocks.length <= 1;
    for (const [index, token] of statement.entries()) {
      if (index === Math.max(0, bindingIndex)) supportedContext = !unmatchedBlock && blocks.every(Boolean) && blocks.length <= 1;
      if (token.kind !== 'symbol') continue;
      if (token.value === '{') blocks.push(blocks.length === 0 && matches(statement.slice(0, index), 'function page_init()'));
      if (token.value === '}') {
        if (!blocks.length) unmatchedBlock = true;
        else blocks.pop();
      }
    }
    if (bindingIndex >= 0) {
      flush();
      // A preceding, fully closed native if block can share this semicolon-
      // delimited statement. It must not turn the following binding into a wrapper.
      let bindingStart = 0;
      while (statement[bindingStart]?.kind === 'symbol' && statement[bindingStart].value === '}') bindingStart += 1;
      const prefix = statement.slice(bindingStart, bindingIndex);
      const realm = (['parent', 'window'] as const).find((candidate) =>
        matches(prefix, 'var sel = ' + candidate + '.')
        || matches(prefix, 'function page_init() { var sel = ' + candidate + '.'));
      const args = argumentsOf(statement, bindingIndex + 1);
      const form = literal(args?.[0]);
      const range = literal(args?.[1]);
      const exact = form === machine + '_main_form' && range === machine + 'range';
      const other = form !== undefined && range !== undefined
        && form !== machine + '_main_form' && range !== machine + 'range';
      active = {
        scope: exact ? 'target' : other ? 'other' : 'unknown', realm, phase: 'bound', indexes: [], selected: [],
        invalid: !args || args.length !== 2 || !supportedContext || !realm,
      };
      continue;
    }
    if (!active) {
      // An option update without a proven selector binding is unknown, not an
      // absent paginator. It cannot establish indexes for this machine.
      if (statement.some((token) => token.kind === 'word' && token.value === 'addSelectOption')) {
        results.push({ indexes: [], status: 'invalid' });
      }
      continue;
    }
    if (active.scope === 'other') continue;
    if (!supportedContext && active.phase !== 'closed') active.invalid = true;
    const name = statement[0]?.kind === 'word' ? statement[0].value : '';
    const args = argumentsOf(statement, 1);
    if (name === 'disableSelect' && args?.length === 3
      && matches(args[0], 'sel') && active.realm && matches(args[2], active.realm)) {
      if (matches(args[1], 'true') && active.phase === 'bound') active.phase = 'disabled';
      else if (matches(args[1], 'false') && active.phase === 'options') active.phase = 'closed';
      else active.invalid = true;
      continue;
    }
    if (name === 'deleteAllSelectOptions' && args?.length === 1 && matches(args[0], 'sel')) {
      if (active.phase !== 'disabled') active.invalid = true;
      active.phase = 'cleared';
      continue;
    }
    if (name === 'addSelectOption') {
      const index = pageIndex(literal(args?.[3]));
      const scoped = args?.length === 6 && Boolean(active.realm)
        && matches(args[0], active.realm + '.document') && matches(args[1], 'sel')
        && matches(args[5], active.realm || '');
      if (active.scope === 'target' && scoped && index !== undefined) active.indexes.push(index);
      if (!scoped || index === undefined || literal(args?.[2]) === undefined
        || !(matches(args[4], 'true') || matches(args[4], 'false'))
        || !(active.phase === 'cleared' || active.phase === 'options')) active.invalid = true;
      if (active.scope === 'target' && scoped && index !== undefined && matches(args[4], 'true')) active.selected.push(index);
      active.phase = 'options';
      continue;
    }
    // No arbitrary code is accepted inside the native declaration. After its
    // closing call, unrelated script statements do not become part of it.
    if (active.phase !== 'closed' || statement.some((token) => token.kind === 'word' && token.value === 'sel')) active.invalid = true;
  }
  flush();
  return results;
}

function selectPagination(select: HTMLSelectElement): NativePagination {
  const options = Array.from(select.options);
  const indexes = options.map((option) => pageIndex(option.getAttribute('value') ?? undefined));
  const explicit = options.filter((option) => option.hasAttribute('selected'));
  const selectedOptions = explicit.length ? explicit : options.filter((option) => option.selected);
  const selected = selectedOptions.length === 1 ? pageIndex(selectedOptions[0].getAttribute('value') ?? undefined) : undefined;
  const invalid = select.multiple || !indexes.length || indexes.some((index) => index === undefined)
    || new Set(indexes).size !== indexes.length || selectedOptions.length !== 1 || selected === undefined;
  return {
    indexes: [...new Set(indexes.filter((index): index is number => index !== undefined))],
    ...(selected === undefined ? {} : { selected }),
    status: invalid ? 'invalid' : 'recognized',
  };
}

/** Read detached HTML only; a recognized script may explicitly select no page. */
export function readNativePagination(html: string, machine: string): NativePagination {
  if (!MACHINE_NAMES.includes(machine)) return { indexes: [], status: 'invalid' };
  const envelope = readNativeMachineEnvelope(html, machine);
  if (envelope.status === 'invalid') return { indexes: [], status: 'invalid' };
  const doc = new DOMParser().parseFromString(envelope.status === 'recognized' ? envelope.rowsHtml : html, 'text/html');
  const candidates: NativePagination[] = [];
  if (envelope.status === 'recognized') candidates.push(...scriptPagination(envelope.paginationSource, machine));
  for (const select of Array.from(doc.querySelectorAll<HTMLSelectElement>('select'))) {
    if (select.name !== machine + 'range' && select.id !== machine + 'range') continue;
    const conflictingIdentity = MACHINE_NAMES.some((other) => other !== machine
      && (select.name === other + 'range' || select.id === other + 'range'));
    candidates.push(conflictingIdentity ? { indexes: [], status: 'invalid' } : selectPagination(select));
  }
  for (const script of Array.from(doc.querySelectorAll('script'))) {
    const type = script.getAttribute('type')?.trim().toLowerCase();
    if (type && !/^(?:text|application)\/(?:java|ecma)script$/.test(type)) continue;
    const parsed = scriptPagination(script.textContent || '', machine);
    candidates.push(...(script.hasAttribute('src') ? parsed.map((item) => ({ ...item, status: 'invalid' as const })) : parsed));
  }
  if (!candidates.length) return { indexes: [], status: 'absent' };
  const indexes = [...new Set(candidates.flatMap((candidate) => candidate.indexes))];
  const selections = [...new Set(candidates.map((candidate) => candidate.selected))];
  const first = candidates[0];
  const invalid = candidates.some((candidate) => candidate.status !== 'recognized'
    || candidate.indexes.length !== first.indexes.length
    || candidate.indexes.some((index) => !first.indexes.includes(index))) || selections.length !== 1;
  return {
    indexes,
    ...(selections.length === 1 && selections[0] !== undefined ? { selected: selections[0] } : {}),
    status: invalid ? 'invalid' : 'recognized',
  };
}
