import fsmExactSourceReader from './fsm-exact-source.js?raw';
import pageWriteRunnerSource from '../../../public/page-write-runner.js?raw';
import type { WriteOperation } from './page-write-runner';

export const PAGE_WRITE_MAIN_WORLD_SOURCE = 'netsuite-powertoys-background';

export interface PageWriteMainWorldEnvelope {
  correlationId: string;
  expiresAt: number;
  operation: WriteOperation;
  pageUrl: string;
  source: typeof PAGE_WRITE_MAIN_WORLD_SOURCE;
}

function serializeForJavaScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildPageWriteMainWorldSource(envelope: PageWriteMainWorldEnvelope): string {
  const serializedEnvelope = serializeForJavaScript(envelope);
  return [
    '(async function () {',
    ...(['fsmConfigurationUpdateWithBackup', 'fsmConfigurationCreateVersion', 'fsmConfigurationActivate'].includes(envelope.operation.kind)
      ? [`  const __NSP_FSM_EXACT_SOURCE__ = ${fsmExactSourceReader};`] : []),
    `  const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${serializedEnvelope});`,
    `  return ${pageWriteRunnerSource}`,
    '}())',
  ].join('\n');
}
