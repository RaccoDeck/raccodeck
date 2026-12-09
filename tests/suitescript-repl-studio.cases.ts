import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext, FeaturePanelHelpers } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { AuditedSuiteRunnerExecutionOutcome } from '../src/core/suite-runner/execution-service';
import { requiresFeatureActivationConsent } from '../src/core/storage/feature-toggles';
import definition from '../src/modules/suitescript-repl-studio/module.definition';
import {
  DEVTOOLS_CONSOLE_INIT_SNIPPET,
  REPL_SNIPPETS,
  buildDeveloperReferenceLinks,
  executeReplSnippet,
  renderReplStudioPanel,
} from '../src/modules/suitescript-repl-studio/module.entry';

const NETSUITE_URL = 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';

function appendContainer(): HTMLDivElement {
  const container = document.createElement('div');
  document.body.append(container);
  return container;
}

function context(scope = new LifecycleScope()): FeatureContext {
  return { scope, url: NETSUITE_URL };
}

function helpers(): FeaturePanelHelpers {
  return {
    close: vi.fn(),
    openFeature: vi.fn(async () => undefined),
    setBusy: vi.fn(),
    setStatus: vi.fn(),
  };
}

function successfulOutcome(preview = '{"answer":42}'): AuditedSuiteRunnerExecutionOutcome {
  return {
    auditFinalized: true,
    intentRecorded: true,
    ok: true,
    reason: 'success',
    result: {
      codeHash: '0123456789abcdef',
      detectedApis: [],
      elapsedMs: 7,
      executionType: 'suitescript2',
      kind: 'suiteRunner',
      mutationDetected: false,
      resultPreview: preview,
      value: { answer: 42 },
    },
    status: 'success',
  };
}

describe('suitescript-repl-studio', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('declares an opt-in experimental debug surface with conservative UI evidence', () => {
    expect(definition.status).toBe('experimental');
    expect(definition.manifest).toMatchObject({
      browserSupport: { chromium: true, firefox: true, safari: false },
      cleanupRequired: true,
      defaultEnabled: false,
      experimental: true,
      id: 'suitescript-repl-studio',
      recommended: false,
      requiredUiCapabilities: ['host-document', 'content-document'],
      riskLevel: 'debug',
      surface: 'launcher',
      uiIsolation: 'shadow',
      uiSupport: {
        classic: 'needs-uat',
        next: 'needs-uat',
        redwood: 'needs-uat',
      },
    });
    expect(requiresFeatureActivationConsent(definition.manifest as any)).toBe(true);
  });

  it('does not expose the previous generic DOM event execution protocol', () => {
    const entrySource = readFileSync('src/modules/suitescript-repl-studio/module.entry.ts', 'utf8');
    const runtimeSource = readFileSync('src/modules/suitescript-repl-studio/module.runtime.ts', 'utf8');
    const combined = `${entrySource}\n${runtimeSource}`;

    expect(combined).not.toContain('nsp-repl-exec-request');
    expect(combined).not.toContain('nsp-repl-exec-response');
    expect(combined).not.toContain('CustomEvent');
    expect(combined).not.toContain('dispatchEvent');
    expect(runtimeSource).toContain('executeAuditedSuiteRunnerOperation');
  });

  it('keeps its SuiteScript 2.x examples awaitable and their runtime explicit', () => {
    const suiteScript2Examples = REPL_SNIPPETS.filter((snippet) => snippet.version === '2.x');
    expect(suiteScript2Examples.length).toBeGreaterThan(0);
    expect(suiteScript2Examples.every((snippet) => snippet.code.includes('return new Promise'))).toBe(true);
    expect(REPL_SNIPPETS.some((snippet) => snippet.version === '1.0' && snippet.code.includes('nlapiGetContext'))).toBe(true);
  });

  it('runs through the shared audited typed transport with the REPL feature identity', async () => {
    const events: string[] = [];
    const beginAudit = vi.fn(async (input) => {
      events.push('intent');
      return { ...input, id: 'repl-intent', status: 'intent-recorded' } as any;
    });
    const runOperation = vi.fn(async (operation: any) => {
      events.push('transport');
      return {
        ok: true as const,
        data: {
          codeHash: operation.codeHash,
          detectedApis: [],
          elapsedMs: 3,
          executionType: 'suitescript2' as const,
          kind: 'suiteRunner' as const,
          mutationDetected: false,
          resultPreview: '{"answer":42}',
          value: { answer: 42 },
        },
      };
    });
    const completeAudit = vi.fn(async () => {
      events.push('complete');
    });

    const outcome = await executeReplSnippet({
      code: 'return { answer: 42 };',
      contextUrl: NETSUITE_URL,
      pageRoot: document,
      version: '2.x',
    }, { beginAudit, completeAudit, runOperation });

    expect(outcome.ok).toBe(true);
    expect(events).toEqual(['intent', 'transport', 'complete']);
    expect(beginAudit).toHaveBeenCalledWith(expect.objectContaining({
      featureId: 'suitescript-repl-studio',
      operation: 'suitescript2Execute',
      riskLevel: 'debug',
    }));
    expect(runOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        executionType: 'suitescript2',
        kind: 'suiteRunner',
        source: 'return { answer: 42 };',
      }),
      15_000,
    );
    expect(runOperation.mock.calls[0]?.[0]).not.toHaveProperty('confirmation');
    expect(runOperation.mock.calls[0]?.[0]).not.toHaveProperty('allowMutation');
  });

  it('rejects a non-NetSuite target before creating audit or transport work', async () => {
    const beginAudit = vi.fn();
    const runOperation = vi.fn();
    const outcome = await executeReplSnippet({
      code: 'return 1;',
      contextUrl: 'https://example.com/app/record.nl',
      pageRoot: document,
      version: '2.x',
    }, { beginAudit, runOperation });

    expect(outcome).toMatchObject({
      intentRecorded: false,
      ok: false,
      reason: 'cancelled-before-execution',
      status: 'not-started',
    });
    expect(beginAudit).not.toHaveBeenCalled();
    expect(runOperation).not.toHaveBeenCalled();
  });

  it('renders Redwood primitives, explicit runtime selection, status, and bounded output', () => {
    const container = appendContainer();
    renderReplStudioPanel(container, context(), helpers(), {
      subscribeLocale: () => () => undefined,
    });

    expect(container.querySelector('[data-nsp-repl-studio]')).not.toBeNull();
    expect(container.querySelectorAll('[data-nsp-component="button"]')).toHaveLength(4);
    expect(container.querySelectorAll('[data-nsp-component="field"]')).toHaveLength(3);
    expect(container.querySelector('[data-nsp-component="status"]')).not.toBeNull();
    expect(container.querySelector<HTMLSelectElement>('[data-testid="repl-studio-runtime"]')?.value).toBe('2.x');
    expect(container.querySelector<HTMLTextAreaElement>('[data-testid="repl-studio-editor"]')?.maxLength).toBe(100_000);
    expect(container.querySelector('[data-testid="repl-studio-status"]')?.textContent).toContain('Nothing runs');
  });

  it('loads a selected example and its matching explicit runtime without executing it', () => {
    const execute = vi.fn();
    const container = appendContainer();
    renderReplStudioPanel(container, context(), helpers(), {
      execute,
      subscribeLocale: () => () => undefined,
    });
    const snippet = container.querySelector<HTMLSelectElement>('[data-testid="repl-studio-snippet"]')!;
    const runtime = container.querySelector<HTMLSelectElement>('[data-testid="repl-studio-runtime"]')!;
    const editor = container.querySelector<HTMLTextAreaElement>('[data-testid="repl-studio-editor"]')!;

    snippet.value = '2';
    snippet.dispatchEvent(new Event('change', { bubbles: true }));

    expect(runtime.value).toBe('1.0');
    expect(editor.value).toContain('nlapiGetContext');
    expect(execute).not.toHaveBeenCalled();
  });

  it('coalesces a Run click and Ctrl+Enter while one execution is pending', async () => {
    let resolveExecution!: (outcome: AuditedSuiteRunnerExecutionOutcome) => void;
    const execute = vi.fn(() => new Promise<AuditedSuiteRunnerExecutionOutcome>((resolve) => {
      resolveExecution = resolve;
    }));
    const container = appendContainer();
    renderReplStudioPanel(container, context(), helpers(), {
      execute,
      subscribeLocale: () => () => undefined,
    });
    const run = container.querySelector<HTMLButtonElement>('[data-testid="repl-studio-run"]')!;
    const editor = container.querySelector<HTMLTextAreaElement>('[data-testid="repl-studio-editor"]')!;

    run.click();
    editor.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 'Enter' }));

    expect(execute).toHaveBeenCalledOnce();
    expect(run.disabled).toBe(true);
    expect(editor.disabled).toBe(true);
    resolveExecution(successfulOutcome());
    await vi.waitFor(() => expect(run.disabled).toBe(false));
    expect(container.querySelector('[data-testid="repl-studio-output"]')?.textContent).toBe('{"answer":42}');
  });

  it('removes its panel and suppresses a late result after lifecycle disposal', async () => {
    let resolveExecution!: (outcome: AuditedSuiteRunnerExecutionOutcome) => void;
    const execute = vi.fn(() => new Promise<AuditedSuiteRunnerExecutionOutcome>((resolve) => {
      resolveExecution = resolve;
    }));
    const lifecycle = new LifecycleScope();
    const panelHelpers = helpers();
    const container = appendContainer();
    renderReplStudioPanel(container, context(lifecycle), panelHelpers, {
      execute,
      subscribeLocale: () => () => undefined,
    });
    container.querySelector<HTMLButtonElement>('[data-testid="repl-studio-run"]')!.click();

    await lifecycle.dispose();
    resolveExecution(successfulOutcome('late result'));
    await Promise.resolve();
    await Promise.resolve();

    expect(container.querySelector('[data-nsp-repl-studio]')).toBeNull();
    expect(panelHelpers.setBusy).toHaveBeenLastCalledWith(false);
  });

  it('updates translated labels without replacing source, validated output, or focus', async () => {
    let language: 'en' | 'fr' = 'en';
    let refresh: () => void = () => undefined;
    const translations: Record<string, string> = {
      replStudioSourceLabel: 'Code SuiteScript',
      replStudioStatusSuccess: 'Exécution terminée et auditée.',
      replStudioTitle: 'Studio REPL SuiteScript',
    };
    const translate = (key: string, fallback = key) => language === 'fr' ? translations[key] ?? `FR ${fallback}` : fallback;
    const container = appendContainer();
    renderReplStudioPanel(container, context(), helpers(), {
      execute: vi.fn(async () => successfulOutcome('stable validated output')),
      subscribeLocale: (callback) => {
        refresh = callback;
        return () => undefined;
      },
      translate,
    });
    const editor = container.querySelector<HTMLTextAreaElement>('[data-testid="repl-studio-editor"]')!;
    editor.value = 'return { preserved: true };';
    container.querySelector<HTMLButtonElement>('[data-testid="repl-studio-run"]')!.click();
    await vi.waitFor(() => expect(container.querySelector('[data-testid="repl-studio-output"]')?.textContent).toBe('stable validated output'));
    editor.focus();

    language = 'fr';
    refresh();

    expect(container.querySelector('h2')?.textContent).toBe('Studio REPL SuiteScript');
    expect(container.querySelector('.nsp-rds-field-label')?.textContent).toContain('FR');
    expect(editor.value).toBe('return { preserved: true };');
    expect(container.querySelector('[data-testid="repl-studio-output"]')?.textContent).toBe('stable validated output');
    expect(document.activeElement).toBe(editor);
  });

  it('clears only in-memory output and never launches execution', () => {
    const execute = vi.fn();
    const container = appendContainer();
    renderReplStudioPanel(container, context(), helpers(), {
      execute,
      subscribeLocale: () => () => undefined,
    });
    container.querySelector<HTMLButtonElement>('[data-testid="repl-studio-clear"]')!.click();

    expect(container.querySelector('[data-testid="repl-studio-output"]')?.textContent).toBe('Output cleared.');
    expect(container.querySelector<HTMLButtonElement>('[data-testid="repl-studio-export"]')?.disabled).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });

  it('provides DevTools console AMD snippet and developer reference links', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    expect(DEVTOOLS_CONSOLE_INIT_SNIPPET).toContain("require(['N/currentRecord'");
    expect(DEVTOOLS_CONSOLE_INIT_SNIPPET).toContain('window.N =');
    expect(DEVTOOLS_CONSOLE_INIT_SNIPPET.match(/if \('N' in window\)/g)).toHaveLength(2);

    const links = buildDeveloperReferenceLinks('https://123456.app.netsuite.com/app/center/card.nl');
    expect(links).toHaveLength(3);
    expect(links[0]?.href).toContain('rcbrowser.nl');
    expect(links[1]?.href).toContain('srbrowser');
    expect(links[2]?.href).toContain('helpcenter.nl?topic=SUITEANSWERS');

    const container = appendContainer();
    renderReplStudioPanel(container, context(), helpers(), {
      subscribeLocale: () => () => undefined,
    });

    const copyBtn = container.querySelector<HTMLButtonElement>('[data-testid="repl-studio-copy-snippet"]')!;
    expect(copyBtn).not.toBeNull();
    copyBtn.click();
    expect(writeText).toHaveBeenCalledWith(DEVTOOLS_CONSOLE_INIT_SNIPPET);

    const refNav = container.querySelector('.nsp-repl-references');
    expect(refNav).not.toBeNull();
    const renderedLinks = container.querySelectorAll<HTMLAnchorElement>('.nsp-repl-ref-link');
    expect(renderedLinks).toHaveLength(3);
    expect(renderedLinks[0]?.target).toBe('_blank');
    expect(renderedLinks[0]?.rel).toBe('noopener noreferrer');
  });

  it('keeps audited results intact and coalesces clipboard requests', async () => {
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = appendContainer();
    renderReplStudioPanel(container, context(), helpers(), {
      execute: vi.fn(async () => successfulOutcome('audited output')),
      subscribeLocale: () => () => undefined,
    });
    container.querySelector<HTMLButtonElement>('[data-testid="repl-studio-run"]')!.click();
    await vi.waitFor(() => expect(container.querySelector('[data-testid="repl-studio-output"]')?.textContent).toBe('audited output'));
    const copy = container.querySelector<HTMLButtonElement>('[data-testid="repl-studio-copy-snippet"]')!;
    copy.click(); copy.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(copy.getAttribute('aria-busy')).toBe('true');
    finish();
    await vi.waitFor(() => expect(copy.disabled).toBe(false));
    expect(container.querySelector('[data-testid="repl-studio-output"]')?.textContent).toBe('audited output');
    expect(container.querySelector('[data-testid="repl-studio-copy-status"]')?.textContent).toContain('outside the RaccoDeck audit');
  });

  it('reports clipboard rejection and suppresses a late copy result on disposal', async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = appendContainer();
    const scope = new LifecycleScope();
    const panelHelpers = helpers();
    renderReplStudioPanel(container, context(scope), panelHelpers, { subscribeLocale: () => () => undefined });
    const copy = container.querySelector<HTMLButtonElement>('[data-testid="repl-studio-copy-snippet"]')!;
    copy.click();
    await vi.waitFor(() => expect(container.querySelector('[data-testid="repl-studio-copy-status"]')?.textContent).toContain('could not be copied'));
    let finish!: () => void;
    writeText.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    copy.click();
    await scope.dispose();
    panelHelpers.setStatus = vi.fn();
    finish(); await Promise.resolve(); await Promise.resolve();
    expect(container.children).toHaveLength(0);
    expect(panelHelpers.setStatus).not.toHaveBeenCalled();
  });

  it('does not build developer links on an untrusted origin', () => {
    for (const url of ['https://example.com/app/center/card.nl', 'http://123456.app.netsuite.com/app/center/card.nl', 'https://user@123456.app.netsuite.com/app/center/card.nl']) {
      expect(new URL(buildDeveloperReferenceLinks(url)[0]!.href).origin).toBe('https://system.netsuite.com');
    }
  });
});
