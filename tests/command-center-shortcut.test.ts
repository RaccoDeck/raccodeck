import { Window } from 'happy-dom';
import { describe, expect, it, vi } from 'vitest';
import {
  handleCommandCenterShortcut,
  isCommandCenterShortcut,
} from '../src/core/command-center-shortcut';

const testWindow = new Window();

function shortcutEvent(): KeyboardEvent {
  return new testWindow.KeyboardEvent('keydown', {
    cancelable: true,
    ctrlKey: true,
    key: 'k',
    shiftKey: true,
  }) as unknown as KeyboardEvent;
}

describe('Command Center shortcut boundary', () => {
  it('recognizes only Ctrl/Cmd+Shift+K', () => {
    expect(isCommandCenterShortcut(shortcutEvent())).toBe(true);
    expect(
      isCommandCenterShortcut(
        new testWindow.KeyboardEvent('keydown', {
          ctrlKey: true,
          key: 'k',
        }) as unknown as KeyboardEvent,
      ),
    ).toBe(false);
  });

  it('prevents the native action synchronously before launch settles', () => {
    const launch = vi.fn(
      () => new Promise<unknown>(() => undefined),
    );
    const event = shortcutEvent();

    expect(
      handleCommandCenterShortcut(event, {
        blocked: false,
        enabled: true,
        launch,
      }),
    ).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(launch).toHaveBeenCalledOnce();
  });

  it('does not reserve the shortcut while disabled or blocked', () => {
    const launch = vi.fn(async () => undefined);
    const disabledEvent = shortcutEvent();
    const blockedEvent = shortcutEvent();

    expect(
      handleCommandCenterShortcut(disabledEvent, {
        blocked: false,
        enabled: false,
        launch,
      }),
    ).toBe(false);
    expect(
      handleCommandCenterShortcut(blockedEvent, {
        blocked: true,
        enabled: true,
        launch,
      }),
    ).toBe(false);
    expect(disabledEvent.defaultPrevented).toBe(false);
    expect(blockedEvent.defaultPrevented).toBe(false);
    expect(launch).not.toHaveBeenCalled();
  });
});
