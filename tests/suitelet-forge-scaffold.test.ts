// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SUITELET_CONFIG,
  entry,
  generateSuiteletCode,
  type SuiteletForgeConfig,
} from '../src/modules/suitelet-forge-scaffold/module.entry';

describe('suitelet-forge-scaffold module', () => {
  it('generates standard form Suitelet code with SuiteScript 2.1 syntax', () => {
    const config: SuiteletForgeConfig = {
      ...DEFAULT_SUITELET_CONFIG,
      pageTitle: 'Customer Review Portal',
      hasSublist: true,
    };

    const code = generateSuiteletCode(config);
    expect(code).toContain('@NApiVersion 2.1');
    expect(code).toContain('@NScriptType Suitelet');
    expect(code).toContain("title: 'Customer Review Portal'");
    expect(code).toContain("define(['N/ui/serverWidget', 'N/log']");
    expect(code).toContain('form.addSubmitButton');
    expect(code).toContain('form.addSublist');
  });

  it('generates json-api REST Suitelet code', () => {
    const config: SuiteletForgeConfig = {
      ...DEFAULT_SUITELET_CONFIG,
      templateType: 'json-api',
    };

    const code = generateSuiteletCode(config);
    expect(code).toContain('application/json');
    expect(code).toContain('JSON.stringify');
    expect(code).toContain("request.method === 'GET'");
    expect(code).toContain("request.method === 'POST'");
  });

  it('renders interactive panel and updates code preview upon selector change', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    entry.renderPanel?.(container, {
      url: window.location.href,
      settings: {},
    }, helpers);

    const panel = container.querySelector('[data-testid="suitelet-forge-panel"]');
    expect(panel).not.toBeNull();

    const typeSelect = container.querySelector<HTMLSelectElement>('[data-testid="suitelet-forge-type-select"]');
    const codeOutput = container.querySelector<HTMLTextAreaElement>('[data-testid="suitelet-forge-code-output"]');

    expect(typeSelect).not.toBeNull();
    expect(codeOutput).not.toBeNull();
    expect(codeOutput?.value).toContain('createForm');

    if (typeSelect) {
      typeSelect.value = 'json-api';
      typeSelect.dispatchEvent(new Event('change'));
      expect(codeOutput?.value).toContain('application/json');
    }
  });
});
