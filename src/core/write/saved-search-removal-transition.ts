/** One-shot public DOM transition witness. Matching clones do not prove their
 * author, listeners, expandos or off-tree history. MAIN/intrinsics are trusted.
 * The self-contained factory is mirrored in the packaged MAIN receiver. */
export function createSavedSearchRemovalTransition(table: HTMLTableElement, candidate: HTMLTableRowElement, hash: (value: string) => string, attempt: string) {
  let firstReason: Exclude<SavedSearchTransitionReason, 'not-observed' | 'none'> | undefined;
  let startObserved = false;
  const remember = (reason: NonNullable<typeof firstReason>): void => { firstReason ??= reason; };
  const checked = (value: boolean, reason: NonNullable<typeof firstReason>): boolean => { if (!value) remember(reason); return value; };
  const doc = table.ownerDocument;
  const apply = Reflect.apply;
  const byteLength = (value: string) => new TextEncoder().encode(value).length;
  const owned = '[data-nsp-injected],[data-nsp-shadow-surface],[data-nsp-placement-slot],[data-nsp-field-id-badge="1"]';
  const excluded = (node: Node): boolean => node instanceof Element && node.matches(owned) && !node.matches('td,th,tr,table');
  const ignored = (record: MutationRecord): boolean => {
    const element = record.target instanceof Element ? record.target : record.target.parentElement;
    const root = element?.closest(owned);
    if (root && !root.matches('td,th,tr,table')) return true;
    if (record.type === 'attributes' && ['class', 'style', 'data-nsp-field-highlight'].includes(record.attributeName ?? '')) return true;
    const changes = [...record.addedNodes, ...record.removedNodes];
    return record.type === 'childList' && changes.length > 0 && changes.every(excluded);
  };
  const children = (node: Node): Node[] => Array.from(node.childNodes).filter(node => !excluded(node));
  const markup = (node: Node): string => {
    if (!(node instanceof Element)) return JSON.stringify([node.nodeType, node.nodeValue]);
    const clone = node.cloneNode(true) as Element;
    clone.querySelectorAll(owned).forEach(node => { if (!node.matches('td,th,tr,table')) node.remove(); });
    for (const element of [clone, ...clone.querySelectorAll('*')]) {
      element.removeAttribute('class'); element.removeAttribute('style'); element.removeAttribute('data-nsp-field-highlight');
    }
    return clone.outerHTML;
  };
  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr[id^="returnfields_row_"]'));
  if (!rows.length || rows.length > 500 || rows.at(-1) !== candidate || candidate.closest('table') !== table
    || rows.some((row, i) => row.id !== `returnfields_row_${i + 1}` || row.getAttribute('data-line-number') !== String(i + 1)
      || row.querySelector('input,select,textarea,[contenteditable]') || row.closest('table') !== table)) throw Error('Unsupported removal cohort');
  const keys = rows.map(row => row.getAttribute('data-line-id'));
  if (keys.some(key => !key || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key)) || new Set(keys).size !== keys.length) throw Error('Ambiguous removal keys');
  const tuples = rows.map((row, i) => [row.id, keys[i], markup(row)] as const);
  if (tuples.some(tuple => byteLength(tuple[2]) > 100000) || byteLength(JSON.stringify(tuples)) > 1000000) throw Error('Removal markup bounds');
  const ancestors: { node: Node; parent: Node | null }[] = [];
  for (let node: Node | null = table; node; node = node.parentNode) {
    if (ancestors.length >= 64) throw Error('Removal ancestry bounds');
    ancestors.push({ node, parent: node.parentNode });
  }
  const tokens = new Map<Node, string>();
  const initialChildren = new Map<Node, Node[]>();
  const snapshots = new Map<Node, string>();
  let snapshotBytes = 0, propertyBytes = 0;
  let observeRow: ((node: HTMLTableRowElement) => void) | undefined;
  const redrawParents = new Set<Node>();
  rows.forEach(row => { for (let node = row.parentNode; node; node = node.parentNode) { redrawParents.add(node); if (node === table) break; } });
  const register = (node: Node, token: string): void => {
    if (tokens.has(node) || tokens.size >= 10000) throw Error('Removal token alias/bounds');
    const value = markup(node); snapshotBytes += byteLength(value);
    if (snapshotBytes + propertyBytes > 1000000) throw Error('Removal snapshot byte bounds');
    tokens.set(node, token); snapshots.set(node, value); initialChildren.set(node, children(node));
    if (node instanceof HTMLTableRowElement) observeRow?.(node);
    children(node).forEach((child, i) => register(child, `${token}/${i}`));
  };
  register(table, 'I0');
  ancestors.slice(1).forEach((entry, i) => { tokens.set(entry.node, `A${i}`); });
  // Count the exact JSON UTF-8 spelling before allocating/conserving it. This
  // includes escaped controls/lone surrogates and uses constant extra memory.
  const quotedBytes = (value: string, limit: number): number => {
    let bytes = 2;
    for (const char of value) {
      const code = char.codePointAt(0)!;
      bytes += code === 34 || code === 92 ? 2 : code < 32 ? ([8, 9, 10, 12, 13].includes(code) ? 2 : 6)
        : code >= 0xd800 && code <= 0xdfff ? 6 : code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      if (bytes > limit) { remember('limits'); throw Error('Removal control byte bounds'); }
    }
    if (bytes > limit) { remember('limits'); throw Error('Removal control byte bounds'); }
    return bytes;
  };
  const controlState = (node: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, budget: { bytes: number }): string => {
    const remaining = 1000000 - snapshotBytes - budget.bytes;
    const value = node.value;
    if (typeof value !== 'string') { remember('control-state'); throw Error('Unsupported removal control state'); }
    let bytes = 5 + quotedBytes(value, remaining); // Outer brackets and 3 commas.
    const checked = 'checked' in node ? node.checked : null, disabled = node.disabled;
    if (checked !== null && typeof checked !== 'boolean' || typeof disabled !== 'boolean') { remember('control-state'); throw Error('Unsupported removal control state'); }
    bytes += checked === null || checked ? 4 : 5;
    bytes += disabled ? 4 : 5;
    let selected: boolean[] | null = null;
    if (node instanceof HTMLSelectElement) {
      if (node.options.length > 10000) { remember('limits'); throw Error('Removal control byte bounds'); }
      bytes += 2; selected = [];
      for (let index = 0; index < node.options.length; index++) {
        const state = node.options[index].selected;
        if (typeof state !== 'boolean') { remember('control-state'); throw Error('Unsupported removal control state'); }
        bytes += (index ? 1 : 0) + (state ? 4 : 5);
        if (bytes > remaining) { remember('limits'); throw Error('Removal control byte bounds'); }
        selected.push(state);
      }
    } else bytes += 4;
    if (bytes > remaining) { remember('limits'); throw Error('Removal control byte bounds'); }
    budget.bytes += bytes;
    return JSON.stringify([value, checked, disabled, selected]);
  };
  const propertyBudget = { bytes: 0 };
  const controls = Array.from(table.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea'))
    .filter(control => { const root = control.closest(owned); return !root || root.matches('td,th,tr,table'); })
    .map(control => ({ node: control, state: controlState(control, propertyBudget) }));
  propertyBytes = propertyBudget.bytes;
  const ancestorState = ancestors.map(entry => entry.node instanceof Element ? [entry.node.tagName, entry.node.id, entry.node.getAttribute('name'), entry.node.getAttribute('form')] : [entry.node.nodeType]);
  const commitment = JSON.stringify([markup(table), controls.map(entry => entry.state), ancestorState]);
  if (byteLength(commitment) > 1000000) throw Error('Removal control byte bounds');
  const plan = Object.freeze({ v: 1 as const, profile: 'related-append-last' as const, attempt, domHash: hash(commitment), candidateKey: keys.at(-1)! });
  const entries: { phase: string; record: MutationRecord }[] = [];
  let phase = 'strict', bad = false, accepted = false, consumed = false, fresh = 0, acceptedLength = -1;
  let finalRows: HTMLTableRowElement[] = [];
  const relevant = (record: MutationRecord): boolean => {
    if (ignored(record)) return false;
    if (tokens.has(record.target) && !ancestors.slice(1).some(entry => entry.node === record.target)) return true;
    if (record.target === table || table.contains(record.target)) return true;
    if (ancestors.some(entry => entry.node === record.target) && record.type === 'attributes') return true;
    if (ancestors.slice(1).some(entry => entry.node === record.target)) return [...record.removedNodes, ...record.addedNodes].some(node => ancestors.some(entry => node === entry.node || node instanceof Element && node.contains(entry.node)));
    // The only other registrations are the table subtree, including transient
    // detached descendants. Do not filter them by their final connectivity.
    return true;
  };
  const append = (records: MutationRecord[], tag: string): void => {
    for (const record of records) if (relevant(record)) {
      if (entries.length >= 2000) { remember('limits'); bad = true; break; }
      // Coverage only, not admission/tokenization. Retain intermediate rows at
      // capture time, before transient registrations expire or transport returns.
      for (const node of [...record.addedNodes, ...record.removedNodes]) {
        if (node instanceof HTMLTableRowElement) observeRow!(node);
        if (node instanceof Element) {
          const descendants = node.querySelectorAll<HTMLTableRowElement>('tr');
          if (descendants.length > 1500) { remember('limits'); bad = true; break; }
          descendants.forEach(row => observeRow!(row));
        }
        if (bad) break;
      }
      if (bad) break;
      entries.push({ phase: tag, record });
      if (tag === 'strict' || accepted) { remember('history'); bad = true; }
    }
  };
  const observer = new MutationObserver(records => append(records, phase));
  const subtreeOptions = { childList: true, subtree: true, attributes: true, attributeOldValue: true, characterData: true, characterDataOldValue: true };
  observer.observe(table, subtreeOptions);
  // Retain strict audit coverage even after transient subtree registrations end.
  const watchedRows = new Set<HTMLTableRowElement>();
  observeRow = node => {
    if (watchedRows.has(node)) return;
    // 500 original + at most two 499-survivor incarnations in this profile.
    if (watchedRows.size >= 1500) { remember('limits'); bad = true; return; }
    observer.observe(node, subtreeOptions); watchedRows.add(node);
  };
  rows.forEach(observeRow);
  ancestors.slice(1).forEach(entry => observer.observe(entry.node, { childList: true, attributes: true, attributeOldValue: true, characterData: true, characterDataOldValue: true }));
  const onInput = () => { remember('history'); bad = true; };
  table.addEventListener('input', onInput, true); table.addEventListener('change', onInput, true);
  const drain = (tag = phase): void => append(observer.takeRecords(), tag);
  const current = (): boolean => {
    drain();
    let valid = false;
    const readBudget = { bytes: 0 };
    try { valid = checked(ancestors.every(entry => entry.node.parentNode === entry.parent), 'lifecycle')
      && checked(table.isConnected && doc.getElementById(table.id) === table, 'lifecycle')
      && checked(controls.every(entry => controlState(entry.node, readBudget) === entry.state), 'control-state')
      && checked(!accepted || (Array.from(table.querySelectorAll('tr[id^="returnfields_row_"]')).every((row, index) => row === finalRows[index])
        && table.querySelectorAll('tr[id^="returnfields_row_"]').length === finalRows.length
        && [...snapshots].every(([node, value]) => redrawParents.has(node) || markup(node) === value)), 'history'); }
    catch { remember('unknown'); bad = true; }
    // Property getters above run strictly; drain their records before authority.
    drain();
    return valid && !bad && (!accepted || entries.length === acceptedLength);
  };
  const transcript = (phases?: string[]): { phase: string; records: unknown[] }[] => {
    drain(); if (!current() || phases && phases.length !== entries.length) throw Error('Removal history differs');
    const virtual = new Map([...initialChildren].map(([node, nodes]) => [node, [...nodes]]));
    const currentRows = new Map(rows.map((row, i) => [keys[i], row]));
    const counts = new Map<string, number>(); let removed = 0;
    const result = ['pre', 'delete', 'gap', 'build', 'post'].map(phase => ({ phase, records: [] as unknown[] }));
    const token = (node: Node | null): string | null => { if (!node) return null; const value = tokens.get(node); if (!value) throw Error('Unknown removal anchor'); return value; };
    entries.forEach((entry, i) => {
      const tag = phases?.[i] ?? entry.phase, record = entry.record;
      if (!['delete', 'build'].includes(tag) || record.type !== 'childList' || !virtual.has(record.target)) throw Error('Strict removal history');
      const old = [...record.removedNodes].filter(node => !excluded(node));
      const added = [...record.addedNodes].filter(node => !excluded(node));
      if (!old.length || tag === 'delete' && (old.length !== 1 || added.length > 1)) throw Error('Unsupported removal batch');
      const oldKeys = old.map(node => {
        const slot = rows.findIndex(row => currentRows.get(row.getAttribute('data-line-id')) === node);
        if (slot < 0 || markup(node) !== tuples[slot][2]) throw Error('Unsealed removal row');
        const key = keys[slot]!;
        if (node === candidate) { if (++removed !== 1) throw Error('Candidate repeated'); }
        else { const countKey = `${tag}:${key}`; const count = (counts.get(countKey) ?? 0) + 1; counts.set(countKey, count); if (count > 1) throw Error('Repeated survivor transition'); }
        return key;
      });
      const expected = oldKeys.filter(key => key !== plan.candidateKey);
      if (added.length !== expected.length) throw Error('Removal not bijective');
      added.forEach((node, index) => {
        const slot = keys.indexOf(expected[index]);
        if (!(node instanceof HTMLTableRowElement) || node.getAttribute('data-line-id') !== expected[index] || markup(node) !== tuples[slot][2]
          || tokens.has(node)) throw Error('Unexpected removal incarnation');
        register(node, `R${fresh++}`); currentRows.set(expected[index], node);
      });
      if (oldKeys.includes(plan.candidateKey)) currentRows.delete(plan.candidateKey);
      const state = virtual.get(record.target)!;
      const index = record.previousSibling ? state.indexOf(record.previousSibling) + 1 : 0;
      if (record.previousSibling && index === 0 || old.some((node, offset) => state[index + offset] !== node)
        || (state[index + old.length] ?? null) !== record.nextSibling) throw Error('Uncertain removal anchors');
      const canonical = ['C', token(record.target), token(record.previousSibling), token(record.nextSibling), old.map(token), added.map(token)];
      state.splice(index, old.length, ...added); result.find(segment => segment.phase === tag)!.records.push(canonical);
    });
    if (removed !== 1 || candidate.isConnected || currentRows.size !== rows.length - 1
      || [...virtual].some(([node, state]) => node.isConnected && JSON.stringify(state.map(token)) !== JSON.stringify(children(node).map(token)))
      || [...snapshots].some(([node, value]) => !redrawParents.has(node) && markup(node) !== value)) throw Error('Removal final continuity');
    if (byteLength(JSON.stringify(result)) > 1000000) throw Error('Removal transcript bounds');
    return result;
  };
  return { plan,
    start() {
      startObserved = true;
      if (consumed) { remember('consumed'); return false; }
      if (!current()) return false;
      if (entries.length) { remember('entry'); return false; }
      consumed = true; phase = 'pending'; return true;
    },
    getStartReason(): SavedSearchTransitionReason { return startObserved ? firstReason ?? 'none' : 'not-observed'; },
    strict() { drain('strict'); if (!current()) throw Error('Removal strict gap changed'); },
    invoke(tag: 'delete' | 'build', fn: Function, receiver: object, args: unknown[], certify?: () => void) {
      drain('strict'); if (!current()) throw Error('Removal pre-call changed');
      certify?.(); drain('strict'); if (bad) throw Error('Removal passive certificate changed');
      phase = tag;
      try { return apply(fn, receiver, args); }
      finally { phase = 'strict'; drain(tag); }
    },
    transcript,
    accept(segments: { phase: string; records: unknown[] }[]) {
      if (accepted || !consumed) return false;
      try {
        const phases = segments.flatMap(segment => segment.records.map(() => segment.phase));
        if (JSON.stringify(transcript(phases)) !== JSON.stringify(segments)) return false;
        finalRows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr[id^="returnfields_row_"]'));
        accepted = true; acceptedLength = entries.length; phase = 'strict'; return current();
      } catch { remember('unknown'); bad = true; return false; }
    },
    isCurrent: current,
    isAccepted: () => accepted,
    dispose() { drain(); observer.disconnect(); watchedRows.clear(); table.removeEventListener('input', onInput, true); table.removeEventListener('change', onInput, true); },
  };
}

export type SavedSearchRemovalTransition = ReturnType<typeof createSavedSearchRemovalTransition>;
export type SavedSearchTransitionReason = 'not-observed' | 'none' | 'history' | 'lifecycle' | 'control-state' | 'entry' | 'consumed' | 'limits' | 'unknown';
