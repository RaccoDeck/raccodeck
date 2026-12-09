// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mountFsmStudio } from '../src/modules/nextservice-config-json/studio';

const click = (root: HTMLElement, id: string) => root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click();
describe('FSM controller host contract', () => {
  it('publishes immutable source state, monotonic revisions and save baselines while retaining newer edits', () => {
    const root = document.createElement('div'); document.body.append(root);
    const controller = mountFsmStudio(root, { source: '{"a":1}' });
    const changes: { source: string; originalSource: string; revision: number; valid: boolean; dirty: boolean }[] = [];
    const unsubscribe = controller.subscribe((state) => changes.push(state));
    expect(changes[0]).toMatchObject({ source: '{"a":1}', originalSource: '{"a":1}', valid: true, dirty: false });
    click(root, 'fsm-source-view');
    const input = root.querySelector<HTMLTextAreaElement>('[data-testid="nextservice-draft"]')!;
    input.value = '{"a":2}'; input.dispatchEvent(new Event('input'));
    expect(controller.getState()).toMatchObject({ source: '{"a":2}', dirty: true });
    controller.markSaved('{"a":1.5}');
    expect(controller.getState()).toMatchObject({ source: '{"a":2}', originalSource: '{"a":1.5}', dirty: true });
    controller.load('{"b":1}', '{"b":0}');
    expect(changes.every((state, index) => !index || state.revision > changes[index - 1].revision)).toBe(true);
    const count = changes.length; unsubscribe(); controller.load('{}'); expect(changes).toHaveLength(count);
    controller.dispose();
  });
  it('guards local import and detaches only after an accepted user import', async () => {
    let permit = false; let detached = 0;
    const root = document.createElement('div'); document.body.append(root);
    const controller = mountFsmStudio(root, { source: '{}', beforeReplaceDocument: async () => permit, onDetach: () => { detached++; } });
    click(root, 'fsm-paste'); root.querySelector<HTMLTextAreaElement>('[data-testid="fsm-paste-input"]')!.value = '{"local":true}';
    click(root, 'fsm-load-paste'); await Promise.resolve(); await Promise.resolve();
    expect(controller.getSource()).toBe('{}'); expect(detached).toBe(0);
    permit = true; click(root, 'fsm-load-paste'); await Promise.resolve(); await Promise.resolve();
    expect(controller.getSource()).toBe('{"local":true}'); expect(detached).toBe(1);
    controller.load('{}'); expect(detached).toBe(1); controller.dispose();
  });
  it('does not discard edits made while a local import decision is pending', async () => {
    let resolve!: (allowed: boolean) => void; let detached = 0;
    const root = document.createElement('div'); document.body.append(root);
    const controller = mountFsmStudio(root, { source: '{}', beforeReplaceDocument: () => new Promise<boolean>(done => { resolve = done; }), onDetach: () => { detached++; } });
    click(root, 'fsm-source-view'); click(root, 'fsm-paste');
    root.querySelector<HTMLTextAreaElement>('[data-testid="fsm-paste-input"]')!.value = '{"imported":true}'; click(root, 'fsm-load-paste');
    const input = root.querySelector<HTMLTextAreaElement>('[data-testid="nextservice-draft"]')!;
    input.value = '{"newer":true}'; input.dispatchEvent(new Event('input'));
    resolve(true); await Promise.resolve(); await Promise.resolve();
    expect(controller.getSource()).toBe('{"newer":true}'); expect(detached).toBe(0); controller.dispose();
  });
  it('notifies the host about resolved theme and locale changes without changing the draft', () => {
    const themes: string[] = [], locales: string[] = [];
    const root = document.createElement('div'); document.body.append(root);
    const controller = mountFsmStudio(root, { source: '{}', showLanguageSelector: true, onThemeChange: value => themes.push(value), onLocaleChange: value => locales.push(value) });
    const theme = root.querySelector<HTMLSelectElement>('[data-testid="fsm-theme"]')!;
    theme.value = 'dark'; theme.dispatchEvent(new Event('change'));
    const language = root.querySelector<HTMLSelectElement>('[data-testid="fsm-locale"]')!;
    language.value = 'fr'; language.dispatchEvent(new Event('change'));
    controller.refreshLocale('fr');
    expect(themes.at(-1)).toBe('dark'); expect(locales).toEqual(['fr']); expect(controller.getState().revision).toBe(0); controller.dispose();
  });
  it('permits an import after its guard saves the unchanged draft', async () => {
    const root = document.createElement('div'); document.body.append(root);
    const controller = mountFsmStudio(root, { source: '{"saved":0}', beforeReplaceDocument: async () => { controller.markSaved(controller.getSource()); return true; } });
    click(root, 'fsm-source-view'); const input = root.querySelector<HTMLTextAreaElement>('[data-testid="nextservice-draft"]')!;
    input.value = '{"saved":1}'; input.dispatchEvent(new Event('input'));
    click(root, 'fsm-paste'); root.querySelector<HTMLTextAreaElement>('[data-testid="fsm-paste-input"]')!.value = '{"imported":true}'; click(root, 'fsm-load-paste');
    await Promise.resolve(); await Promise.resolve(); expect(controller.getSource()).toBe('{"imported":true}'); controller.dispose();
  });
});
