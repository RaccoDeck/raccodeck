import { buildP1BrowserDomCollectorSource } from './p1-browser-dom-evidence.mjs';
import { createP1ChromeReloadEvidenceTemplate } from './p1-chrome-reload-evidence.mjs';

export const P1_CHROME_RELOAD_HELPER_GLOBAL = '__NSP_P1_CHROME_RELOAD_EVIDENCE__';

const PHASES = Object.freeze([
  'preReload',
  'postReload',
  'commandCenterOpen',
  'afterEscape',
]);

export function buildP1ChromeReloadConsoleHelperSource() {
  const collectorSource = buildP1BrowserDomCollectorSource();
  const template = JSON.stringify(createP1ChromeReloadEvidenceTemplate());
  const phases = JSON.stringify(PHASES);
  const globalKey = JSON.stringify(P1_CHROME_RELOAD_HELPER_GLOBAL);

  return `(() => {
  const globalKey = ${globalKey};
  const kind = 'p1-chrome-reload-console-helper';
  const phases = Object.freeze(${phases});
  const existing = globalThis[globalKey];
  if (existing?.kind === kind && typeof existing.status === 'function') {
    return existing.status();
  }
  if (existing !== undefined) {
    throw new Error(globalKey + ' is already owned by another page helper.');
  }

  const captures = Object.fromEntries(phases.map((phase) => [phase, null]));
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const collect = () => ${collectorSource};
  const status = () => {
    const capturedPhases = phases.filter((phase) => captures[phase] !== null);
    return Object.freeze({
      schemaVersion: 1,
      kind,
      globalName: globalKey,
      capturedPhases: Object.freeze(capturedPhases),
      nextPhase: phases.find((phase) => captures[phase] === null) ?? null,
      complete: capturedPhases.length === phases.length,
    });
  };
  const api = Object.freeze({
    schemaVersion: 1,
    kind,
    phases,
    capture(phase) {
      if (!phases.includes(phase)) {
        throw new Error('Unsupported P1 reload phase: ' + String(phase));
      }
      const nextPhase = phases.find((candidate) => captures[candidate] === null);
      if (nextPhase === null || nextPhase === undefined) {
        throw new Error('All P1 reload phases are already captured.');
      }
      if (phase !== nextPhase) {
        throw new Error('Expected P1 reload phase ' + nextPhase + ', received ' + phase + '.');
      }
      captures[phase] = collect();
      return Object.freeze({
        phase,
        snapshot: clone(captures[phase]),
        status: status(),
      });
    },
    exportTemplate() {
      const currentStatus = status();
      if (!currentStatus.complete) {
        throw new Error('Capture every P1 reload phase before exporting.');
      }
      const output = clone(${template});
      output.observedAt = new Date().toISOString();
      output.captures = clone(captures);
      return output;
    },
    status,
  });
  Object.defineProperty(globalThis, globalKey, {
    configurable: true,
    enumerable: false,
    value: api,
    writable: false,
  });
  return api.status();
})()`;
}
