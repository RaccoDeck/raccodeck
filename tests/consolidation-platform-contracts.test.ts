import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getModuleDefinition } from '../src/composition/module-catalog';

// This is a reviewed pilot cohort, not another production registration table.
const COHORT = [
  ['cancel-button-override', 'session'],
  ['saved-search-batch-filters', 'session'],
  ['suitescript-repl-studio', 'debug'],
  ['customization-quick-finder', 'read'],
  ['integration-log-reporting', 'export'],
] as const;

describe('consolidated feature platform contracts', () => {
  it.each(COHORT)('%s starts off, advertises its risk and does not claim unverified compatibility', (id, risk) => {
    const definition = getModuleDefinition(id);
    expect(definition, `Missing canonical definition: ${id}`).toBeDefined();
    expect(definition!.status).toBe('experimental');
    expect(definition!.manifest.experimental).toBe(true);
    expect(definition!.manifest.defaultEnabled).toBe(false);
    expect(definition!.manifest.riskLevel).toBe(risk);
    expect(Object.values(definition!.manifest.uiSupport ?? {})).not.toContain('supported');
    expect(readFileSync(`src/modules/${id}/README.md`, 'utf8').trim().length).toBeGreaterThan(100);
  });

  it.each(COHORT)('%s uses actual context and shared runtime boundaries', (id) => {
    // Follow the entire local implementation, including runtime/implementation
    // files behind a barrel; scanning only module.entry.ts gives false greens.
    const entry = readdirSync(`src/modules/${id}`).filter((name) => name.endsWith('.ts'))
      .map((name) => readFileSync(`src/modules/${id}/${name}`, 'utf8')).join('\n');
    expect(entry).not.toMatch(/\bcontext\.(document|featureId)\b/);
    expect(entry).not.toMatch(/createElement\(\s*['"]script['"]\s*\)/);
    expect(entry).not.toMatch(/\bnew\s+(?:Function|MutationObserver)\s*\(/);
    expect(entry).not.toMatch(/\bdispatchEvent\(\s*new\s+CustomEvent\s*\(/);
    expect(entry).not.toMatch(/\b(?:setInterval|setTimeout)\s*\(/);
  });
});
