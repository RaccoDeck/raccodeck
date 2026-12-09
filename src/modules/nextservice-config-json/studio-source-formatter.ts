import { parseFsmDocument } from './studio-document';

/** Explicit whitespace-only formatting. Every JSON token is copied verbatim. */
export function formatFsmSource(source: string): string {
  const parsed = parseFsmDocument(source);
  if (!parsed.valid) throw new Error(parsed.diagnostics[0]?.message ?? 'Invalid configuration JSON.');
  const tokens = source.match(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:]+/g) ?? [];
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const output: string[] = [];
  let depth = 0;
  const indent = () => output.push(newline, '  '.repeat(depth));
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === '{' || token === '[') {
      output.push(token); depth++;
      if (tokens[index + 1] !== (token === '{' ? '}' : ']')) indent();
    } else if (token === '}' || token === ']') {
      depth--;
      if (tokens[index - 1] !== (token === '}' ? '{' : '[')) indent();
      output.push(token);
    } else if (token === ',') { output.push(token); indent(); }
    else if (token === ':') output.push(': ');
    else output.push(token);
  }
  if (/[\r\n]\s*$/.test(source)) output.push(newline);
  return output.join('');
}

/** Compact single-line minification. Every JSON token is copied verbatim without extraneous whitespace. */
export function minifyFsmSource(source: string): string {
  const parsed = parseFsmDocument(source);
  if (!parsed.valid) throw new Error(parsed.diagnostics[0]?.message ?? 'Invalid configuration JSON.');
  const tokens = source.match(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:]+/g) ?? [];
  return tokens.join('');
}

/** Detects if source is non-empty and on a single line without line breaks. */
export function isMinifiedFsmSource(source: string): boolean {
  return !/[\r\n]/.test(source) && source.trim().length > 0;
}
