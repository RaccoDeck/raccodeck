import { readFileSync, readdirSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';

function collectTypeScriptFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return collectTypeScriptFiles(path);
    return entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name) ? [normalize(path)] : [];
  });
}

const intervalOwners = new Map([
  [normalize(join('src', 'modules', 'advanced-field-help-panel', 'module.entry.ts')), 'clearInterval'],
  [normalize(join('src', 'modules', 'script-log-live-mode', 'module.entry.ts')), 'clearInterval'],
  [normalize(join('src', 'modules', 'status-page-auto-refresh', 'module.entry.ts')), 'clearInterval'],
  [normalize(join('src', 'modules', 'suitescript-content-search', 'secured-panel.ts')), 'scope.add(() => ownerWindow.clearInterval'],
]);

const animationFrameOwners = new Map([
  [normalize(join('src', 'modules', 'account-switcher-collapse', 'module.entry.ts')), 'if (!enabled || !popover.isConnected) return'],
  [normalize(join('src', 'modules', 'account-switcher-shared.ts')), 'if (isEnabled()) run()'],
  [normalize(join('src', 'modules', 'advanced-field-help-panel', 'module.entry.ts')), 'cancelAdvancedFieldHelpAsyncWork'],
  [normalize(join('src', 'modules', 'advanced-field-help-panel', 'tabbed-layout.ts')), 'cancelAnimationFrame(pendingFrame)'],
  [normalize(join('src', 'modules', 'in-search-preview', 'lifecycle-entry.ts')), 'cancelAnimationFrame(contextBannerClearanceFrame)'],
  [normalize(join('src', 'modules', 'role-account-switcher', 'module.entry.ts')), 'cancelAnimationFrame(state.positionFrame)'],
  [normalize(join('src', 'modules', 'role-finder', 'module.entry.ts')), 'if (!enabled) return'],
  [normalize(join('src', 'modules', 'transaction-journey-map', 'invoice-rail.ts')), 'view.cancelAnimationFrame(animation)'],
]);

const mutationObserverOwners = new Map([
  [normalize(join('src', 'modules', 'account-badge-colors', 'module.entry.ts')), 'documentObserver?.disconnect'],
  [normalize(join('src', 'modules', 'account-badges', 'module.entry.ts')), 'menuObserver.disconnect'],
  [normalize(join('src', 'modules', 'account-id-display', 'module.entry.ts')), 'documentObserver.disconnect'],
  [normalize(join('src', 'modules', 'account-switcher-collapse', 'module.entry.ts')), 'documentObserver?.disconnect'],
  [normalize(join('src', 'modules', 'account-switcher-grouping', 'module.entry.ts')), 'documentObserver?.disconnect'],
  [normalize(join('src', 'modules', 'advanced-field-help-panel', 'module.entry.ts')), 'observers.mutation.disconnect'],
  [normalize(join('src', 'modules', 'advanced-pdf-template-documenter', 'advanced-pdf-power-tools.ts')), 'editorObserver?.disconnect'],
  [normalize(join('src', 'modules', 'better-page-titles', 'module.entry.ts')), 'observer.disconnect'],
  [normalize(join('src', 'modules', 'color-theme', 'module.entry.ts')), 'colorThemeObserver?.disconnect'],
  [normalize(join('src', 'modules', 'coloured-field-groups', 'module.entry.ts')), 'this.observer?.disconnect'],
  [normalize(join('src', 'modules', 'csv-import-status-exporter', 'module.entry.ts')), 'scope.observe(observer'],
  [normalize(join('src', 'modules', 'fixed-tabs', 'module.entry.ts')), 'this.observer?.disconnect'],
  [normalize(join('src', 'modules', 'hide-account-info', 'module.entry.ts')), 'activeObserver?.disconnect'],
  [normalize(join('src', 'modules', 'in-search-preview', 'lifecycle-entry.ts')), 'scope.observe(bannerObserver'],
  [normalize(join('src', 'modules', 'role-account-switcher', 'module.entry.ts')), 'observer?.disconnect'],
  [normalize(join('src', 'modules', 'role-finder', 'module.entry.ts')), 'documentObserver?.disconnect'],
  [normalize(join('src', 'modules', 'script-auto-name', 'lifecycle-entry.ts')), 'scope.observe(new PageMutationObserver'],
  [normalize(join('src', 'modules', 'script-notes-formatter', 'module.entry.ts')), 'fallbackObserver?.disconnect'],
  [normalize(join('src', 'modules', 'smaller-dropdown-options', 'module.entry.ts')), 'this.observer?.disconnect'],
  [normalize(join('src', 'modules', 'smaller-navigation-options', 'module.entry.ts')), 'this.observer?.disconnect'],
  [normalize(join('src', 'modules', 'smaller-sublist-headers', 'module.entry.ts')), 'this.observer?.disconnect'],
  [normalize(join('src', 'modules', 'sublist-line-numbers', 'module.entry.ts')), 'this.observer?.disconnect'],
  [normalize(join('src', 'modules', 'transaction-journey-map', 'invoice-rail.ts')), 'observer.disconnect()'],
  [normalize(join('src', 'modules', 'transaction-journey-map', 'next-frame-channel.ts')), 'observer.disconnect()'],
  [normalize(join('src', 'modules', 'workflow-field-finder', 'workflow-explorer.ts')), 'this.#observer?.disconnect'],
]);

describe('recurring resource lifecycle policy', () => {
  it('keeps recurring polling confined to audited modules with explicit cleanup', () => {
    const filesWithIntervals = collectTypeScriptFiles(join('src', 'modules'))
      .filter((path) => /\bsetInterval\b/.test(readFileSync(path, 'utf8')))
      .sort();

    expect(filesWithIntervals).toEqual([...intervalOwners.keys()].sort());
    for (const [path, cleanupEvidence] of intervalOwners) {
      expect(readFileSync(path, 'utf8'), path).toContain(cleanupEvidence);
    }
  });

  it('keeps every animation-frame callback under a cancellation or lifecycle guard', () => {
    const filesWithAnimationFrames = collectTypeScriptFiles(join('src', 'modules'))
      .filter((path) => /\brequestAnimationFrame\s*\(/.test(readFileSync(path, 'utf8')))
      .sort();

    expect(filesWithAnimationFrames).toEqual([...animationFrameOwners.keys()].sort());
    for (const [path, cleanupEvidence] of animationFrameOwners) {
      expect(readFileSync(path, 'utf8'), path).toContain(cleanupEvidence);
    }
  });

  it('keeps every module MutationObserver under an audited cleanup owner', () => {
    const filesWithMutationObservers = collectTypeScriptFiles(join('src', 'modules'))
      // Modules normally use the owner document's constructor (`const Observer =
      // document.defaultView?.MutationObserver`) so that Classic iframes and
      // Redwood documents do not leak observers into the wrong window. Keep
      // that safe pattern inside this inventory as well as direct constructors.
      .filter((path) => /new\s+(?:Observer|MutationObserver|MutationObserverConstructor|MutationObserverCtor|PageMutationObserver)\b/.test(readFileSync(path, 'utf8')))
      .sort();

    expect(filesWithMutationObservers).toEqual([...mutationObserverOwners.keys()].sort());
    for (const [path, cleanupEvidence] of mutationObserverOwners) {
      expect(readFileSync(path, 'utf8'), path).toContain(cleanupEvidence);
    }
  });
});
