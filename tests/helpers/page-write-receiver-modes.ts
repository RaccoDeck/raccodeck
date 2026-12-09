import { readFileSync } from 'node:fs';
import { compactCanonicalReceiver } from '../../tools/page-write-raw-plugin.mjs';

export const pageWriteReceiverModes = ['original', 'compact'] as const;
export type PageWriteReceiverMode = typeof pageWriteReceiverModes[number];
export async function loadPageWriteReceivers() {
  const original = readFileSync('public/page-write-runner.js', 'utf8');
  return { original, compact: await compactCanonicalReceiver(original) };
}

/** The real serializer remains in use. Substitute its exact raw expression only
 * at the declared native execution seam, as the build-only raw plugin does. */
export function representPageWriteInjection(code: string, receivers: Awaited<ReturnType<typeof loadPageWriteReceivers>>, mode: PageWriteReceiverMode): string {
  const parts = code.split(receivers.original);
  if (parts.length !== 2) throw new Error('Expected exactly one actual page-write receiver expression at the execution seam.');
  return parts[0] + receivers[mode] + parts[1];
}
