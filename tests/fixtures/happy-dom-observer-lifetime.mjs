import { Window } from 'happy-dom';

if (typeof globalThis.gc !== 'function') {
  throw new Error('The observer lifetime fixture requires native GC via --expose-gc.');
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));
const win = new Window({
  settings: {
    navigation: {
      disableChildFrameNavigation: true,
      disableChildPageNavigation: true,
      disableMainFrameNavigation: true,
    },
  },
});
let observer;
let freshObserver;
let report;

try {
  const target = win.document.createElement('div');
  win.document.body.append(target);
  let originalDeliveries = 0;
  let freshDeliveries = 0;
  let validRecords = true;
  const callback = (records, owner) => {
    originalDeliveries += 1;
    validRecords &&= owner === observer && records.length === 1 && records.every((record) =>
      record.type === 'attributes' && record.attributeName === 'style' && record.target === target);
  };
  observer = new win.MutationObserver(callback);
  const options = { attributes: true, attributeFilter: ['style'], subtree: true };
  observer.observe(win.document.body, options);

  async function mutate(width) {
    const before = originalDeliveries;
    target.style.width = width;
    // happy-dom delivers its real observer records through queueMicrotask.
    await Promise.resolve();
    await Promise.resolve();
    return originalDeliveries - before;
  }

  const baselineDeliveries = await mutate('300px');
  const deliveriesAfterGc = [];
  for (let round = 0; round < 4; round += 1) {
    // Leave the previous job before collecting: WeakRef targets are protected
    // until that job ends. Keep the Window, observer and user callback alive.
    await nextTurn();
    globalThis.gc();
    await nextTurn();
    deliveriesAfterGc.push(await mutate(`${313 + round}px`));
  }

  freshObserver = new win.MutationObserver((records, owner) => {
    freshDeliveries += 1;
    validRecords &&= owner === freshObserver && records.length === 1 && records.every((record) =>
      record.type === 'attributes' && record.attributeName === 'style' && record.target === target);
  });
  freshObserver.observe(win.document.body, options);
  await mutate('400px');

  report = {
    baselineDeliveries,
    deliveriesAfterGc,
    originalDeliveries,
    freshDeliveries,
    targetConnected: target.isConnected,
    observerStillHeld: observer instanceof win.MutationObserver,
    callbackStillHeld: typeof callback === 'function',
    validRecords,
  };
} finally {
  observer?.disconnect();
  freshObserver?.disconnect();
  await win.happyDOM.close();
}

process.stdout.write(`${JSON.stringify(report)}\n`);
