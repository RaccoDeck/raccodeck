// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scriptConcurrencyHeatmapManifest } from '../src/modules/script-concurrency-heatmap/module.manifest';
import scriptConcurrencyHeatmapEntry, {
  formatDuration,
  formatHour,
  renderScriptConcurrencyHeatmapPanel,
} from '../src/modules/script-concurrency-heatmap/module.entry';
import { HeatmapPanel, type HeatmapCellData } from '../src/modules/script-concurrency-heatmap/HeatmapPanel';
import { LifecycleScope } from '../src/platform/contracts';

describe('script-concurrency-heatmap', () => {
  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('declares expected manifest configuration', () => {
    expect(scriptConcurrencyHeatmapManifest).toMatchObject({
      id: 'script-concurrency-heatmap',
      version: '0.1.0',
      categoryKey: 'categoryDeveloper',
      pack: 'admin-developer',
      groupKey: 'developer-tools',
      surface: 'launcher',
      type: 'manual',
      runtime: 'content',
      defaultEnabled: false,
      riskLevel: 'read',
      iconKey: 'activity',
    });
    expect(scriptConcurrencyHeatmapManifest.keywords).toContain('heatmap');
    expect(scriptConcurrencyHeatmapManifest.keywords).toContain('concurrency');
    expect(scriptConcurrencyHeatmapManifest.experimental).toBe(false);
  });

  it('formats durations correctly', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(-5)).toBe('0s');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(150)).toBe('2m 30s');
    expect(formatDuration(3665)).toBe('1h 1m 5s');
    expect(formatDuration(7200)).toBe('2h 0m 0s');
  });

  it('formats hours correctly', () => {
    expect(formatHour(0)).toBe('12:00 AM');
    expect(formatHour(1)).toBe('1:00 AM');
    expect(formatHour(12)).toBe('12:00 PM');
    expect(formatHour(13)).toBe('1:00 PM');
    expect(formatHour(23)).toBe('11:00 PM');
  });

  it('renders HeatmapPanel with initial data and metrics', async () => {
    const mockData: HeatmapCellData[] = [
      { day: 1, hour: 2, durationSeconds: 7200 }, // Mon 2 AM - 2 hours
      { day: 1, hour: 3, durationSeconds: 3600 }, // Mon 3 AM - 1 hour
      { day: 2, hour: 14, durationSeconds: 1800 }, // Tue 2 PM - 30 min
    ];

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(HeatmapPanel, {
          initialData: mockData,
        }),
      );
    });

    expect(container.textContent).toContain('Script Concurrency Heatmap');
    expect(container.textContent).toContain('3h 30m 0s'); // Total duration: 2h + 1h + 30m
    expect(container.textContent).toContain('Mon 2:00 AM'); // Peak slot
    expect(container.textContent).toContain('Monday'); // Busiest day

    act(() => {
      root.unmount();
    });
  });

  it('handles cell selection and slot inspector', async () => {
    const mockData: HeatmapCellData[] = [
      { day: 2, hour: 10, durationSeconds: 3600 },
    ];

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(HeatmapPanel, {
          initialData: mockData,
        }),
      );
    });

    // Find cell button by title
    const cellBtn = container.querySelector<HTMLButtonElement>('button[title*="Tuesday at 10:00 AM"]');
    expect(cellBtn).toBeTruthy();

    await act(async () => {
      cellBtn?.click();
    });

    // Inspector should now be visible
    expect(container.textContent).toContain('Tuesday at 10:00 AM');
    expect(container.textContent).toContain('Cumulative Execution Time:');

    // Clear selection
    const clearBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Clear Selection'));
    expect(clearBtn).toBeTruthy();

    await act(async () => {
      clearBtn?.click();
    });

    expect(container.textContent).not.toContain('Clear Selection');

    act(() => {
      root.unmount();
    });
  });

  it('handles fetcher error gracefully', async () => {
    const failingFetcher = vi.fn().mockRejectedValue(new Error('SuiteQL permission denied'));
    const statusHandler = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(HeatmapPanel, {
          fetcher: failingFetcher,
          onStatus: statusHandler,
        }),
      );
    });

    expect(container.textContent).toContain('SuiteQL permission denied');
    expect(statusHandler).toHaveBeenCalledWith({
      text: 'SuiteQL permission denied',
      tone: 'error',
    });

    act(() => {
      root.unmount();
    });
  });

  it('renders into container via renderScriptConcurrencyHeatmapPanel and disposes cleanly', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const scope = new LifecycleScope();

    renderScriptConcurrencyHeatmapPanel(container, {
      url: 'https://test.netsuite.com',
      scope,
    });

    expect(container.textContent).toContain('Script Concurrency Heatmap');

    scope.dispose();
    expect(container.innerHTML).toBe('');
  });
});
