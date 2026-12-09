// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';

describe('LifecycleScope', () => {
  it('cleans listeners, observers, timers, nodes, and pending work exactly once', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="target"></div>';
    const target = document.getElementById('target')!;
    const scope = new LifecycleScope();
    const events = vi.fn();
    const mutations = vi.fn();
    const interval = vi.fn();
    const timeout = vi.fn();
    const child = scope.trackNode(document.createElement('span'));
    target.append(child);

    scope.listen(target, 'nsp:test', events);
    scope.observe(new MutationObserver(mutations), target, { attributes: true });
    scope.interval(interval, 10);
    scope.timeout(timeout, 10);

    target.dispatchEvent(new Event('nsp:test'));
    target.setAttribute('data-before', 'true');
    await Promise.resolve();
    vi.advanceTimersByTime(10);
    expect(events).toHaveBeenCalledOnce();
    expect(mutations).toHaveBeenCalledOnce();
    expect(interval).toHaveBeenCalledOnce();
    expect(timeout).toHaveBeenCalledOnce();
    expect(scope.signal.aborted).toBe(false);

    await scope.dispose();
    await scope.dispose();
    target.dispatchEvent(new Event('nsp:test'));
    target.setAttribute('data-after', 'true');
    await Promise.resolve();
    vi.advanceTimersByTime(100);

    expect(scope.signal.aborted).toBe(true);
    expect(events).toHaveBeenCalledOnce();
    expect(mutations).toHaveBeenCalledOnce();
    expect(interval).toHaveBeenCalledOnce();
    expect(timeout).toHaveBeenCalledOnce();
    expect(child.isConnected).toBe(false);
    vi.useRealTimers();
  });

  it('remains best-effort when one disposable fails and disposes late additions', async () => {
    const calls: string[] = [];
    const scope = new LifecycleScope();
    scope.add(() => { calls.push('first'); });
    scope.add(() => {
      calls.push('broken');
      throw new Error('cleanup failed');
    });
    scope.add(() => { calls.push('last'); });

    await scope.dispose();
    scope.add(() => { calls.push('late'); });
    await Promise.resolve();

    expect(calls).toEqual(['last', 'broken', 'first', 'late']);
  });
});
