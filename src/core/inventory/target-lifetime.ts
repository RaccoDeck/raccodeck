import { subscribeDomMutations } from '../observer/observer-bus';

let sequence = 0;
/** Observe only direct ancestry links while a card is open, never page-wide subtree traffic. */
export function watchInventoryTarget(target: HTMLElement, retired: () => void): { valid: boolean; stop: () => void } {
  const links: Array<{ parent: Node; child: Node }> = [];
  let child: Node = target;
  while (child.parentNode && links.length < 64) { links.push({ parent: child.parentNode, child }); child = child.parentNode; }
  if (!target.isConnected || child !== target.ownerDocument) return { valid: false, stop: () => {} };
  let stopped = false;
  const removers: Array<() => void> = [];
  const stop = () => { if (stopped) return; stopped = true; removers.forEach(remove => remove()); };
  for (const link of links) removers.push(subscribeDomMutations(`inventory-target:${++sequence}`, records => {
    if (!stopped && records.some(record => record.target === link.parent && [...record.removedNodes].includes(link.child))) {
      stop(); retired();
    }
  }, link.parent, { subtree: false }));
  return { valid: true, stop };
}
