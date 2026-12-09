import { sha256Hex } from '../../core/security/hash';
import { studioTranslator } from './studio-copy';

export interface PortableFsmPayload {
  format: 'raccodeck-fsm-studio';
  version: 1;
  source: string;
  originalSource: string;
  locale: 'en' | 'fr';
}

function inertJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** Runtime is locally bundled trusted code; configuration is embedded only as inert JSON. */
export function renderPortableFsmHtml(runtime: string, source: string, originalSource: string, locale: 'en' | 'fr' = 'en'): string {
  const language = locale === 'fr' ? 'fr' : 'en';
  // HTML normalizes script newlines. Escape HTML parser sentinels without changing
  // their values inside the string/regexp literals produced by the local bundler.
  const script = runtime.replace(/\r\n?/g, '\n').replace(/<\/script/gi, (match) => '<\\/' + match.slice(2))
    .replace(/<!--/g, '\\x3c!--');
  const digest = btoa(sha256Hex(script).match(/../g)!.map((hex) => String.fromCharCode(Number.parseInt(hex, 16))).join(''));
  const policy = `default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
  const payload: PortableFsmPayload = { format: 'raccodeck-fsm-studio', version: 1, source, originalSource, locale: language };
  return `<!doctype html>
<html lang="${language}" class="nsp-fsm-offline">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>${studioTranslator(language)('title')}</title>
<style>.nsp-fsm-offline,.nsp-fsm-offline-body{margin:0;min-height:100%;background:#f7f7f5;font-family:Arial,Helvetica,sans-serif}.nsp-fsm-offline-root{min-height:100vh;box-sizing:border-box}.nsp-fsm-offline-error{padding:24px;color:#9f2424;white-space:pre-wrap}</style>
</head>
<body class="nsp-fsm-offline-body">
<main id="nsp-fsm-studio-root" class="nsp-fsm-offline-root"></main>
<script id="nsp-fsm-studio-data" type="application/json">${inertJson(payload)}</script>
<script id="nsp-fsm-studio-runtime">${script}</script>
</body>
</html>`;
}
