import fsmExactSourceReader from './fsm-exact-source.js?raw';
import nativePopupEvidenceReader from './native-popup-evidence.js?raw';
import stockInventoryReader from './stock-inventory-reader.js?raw';
import pageReadRunnerSource from '../../../public/page-bridge.js?raw';
import {
  PAGE_READ_MAIN_WORLD_SOURCE,
  type PageReadCommand,
} from '../messaging/page-read-operations';

export interface PageReadMainWorldEnvelope {
  command: PageReadCommand;
  correlationId: string;
  expiresAt: number;
  pageUrl: string;
  payload: Record<string, unknown>;
  source: typeof PAGE_READ_MAIN_WORLD_SOURCE;
}

function serializeForJavaScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildPageReadMainWorldSource(envelope: PageReadMainWorldEnvelope): string {
  const serializedEnvelope = serializeForJavaScript(envelope);
  return [
    '(async function () {',
    ...(['stockInventoryContext', 'stockInventoryRead'].includes(envelope.command) ? [`  const __NSP_STOCK_INVENTORY__ = ${stockInventoryReader};`] : []),
    ...(envelope.command === 'readFsmConfiguration' ? [`  const __NSP_FSM_EXACT_SOURCE__ = ${fsmExactSourceReader};`] : []),
    ...(envelope.command === 'nativePopupEvidence' ? [`  const __NSP_NATIVE_POPUP_EVIDENCE__ = ${nativePopupEvidenceReader};`] : []),
    `  const __NSP_DIRECT_PAGE_READ__ = Object.freeze(${serializedEnvelope});`,
    `  return ${pageReadRunnerSource}`,
    '}())',
  ].join('\n');
}
