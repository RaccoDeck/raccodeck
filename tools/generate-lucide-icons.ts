/**
 * Regeneration aid: imports Lucide only in development and prints the
 * selected __iconNode definitions. Runtime source must never import it.
 */
import * as lucide from 'lucide-react';
const selected = ['Badge', 'Braces', 'ClipboardList', 'Command', 'Download', 'Search', 'ShieldCheck', 'X'];
for (const name of selected) {
  const icon = lucide[name as keyof typeof lucide] as { __iconNode?: unknown } | undefined;
  if (!icon?.__iconNode) throw new Error(`Lucide icon unavailable: ${name}`);
  process.stdout.write(`${name}: ${JSON.stringify(icon.__iconNode)}\n`);
}
