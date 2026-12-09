import type { FsmDocument } from './studio-document';
import type { StudioCopyKey } from './studio-copy';
import type { CodeMirrorSource } from './studio-source-codemirror';
import { formatFsmSource, minifyFsmSource, isMinifiedFsmSource } from './studio-source-formatter';
import { createSvgIcon } from './studio-primitives';
import { button, element, field, input } from './studio-ui';

interface SourceOptions {
  getDocument(): FsmDocument; onChange(source: string): void; onUndo(): void; onRedo(): void;
  locale: 'en' | 'fr'; tr(key: StudioCopyKey): string; onError(message: string): void;
}

/** Lightweight shell: importing Studio does not load CodeMirror until Source is visible. */
export function mountSourceWorkspace(panel: HTMLElement, fallback: HTMLTextAreaElement, options: SourceOptions) {
  const dom = panel.ownerDocument, toolbar = element(dom, 'div', undefined, 'nsp-fsm-toolbar');
  const banner = element(dom, 'div', undefined, 'nsp-fsm-source-banner');
  const host = element(dom, 'div'), note = element(dom, 'div', undefined, 'nsp-fsm-muted');
  const diagnostics = element(dom, 'div', undefined, 'nsp-fsm-status'); diagnostics.dataset.diagnostics = 'true'; diagnostics.setAttribute('role', 'status');
  const findInput = input(dom, '') as HTMLInputElement; findInput.dataset.testid = 'fsm-source-find'; findInput.type = 'search';
  let rich: CodeMirrorSource | undefined, loading = false, failed = false, disposed = false, busy = false;
  let locale = options.locale, tr = options.tr, theme: 'light' | 'dark' | 'inherit' = 'light';
  let advancedButtons: HTMLButtonElement[] = [], formatButton: HTMLButtonElement, minifyButton: HTMLButtonElement, bannerButton: HTMLButtonElement;
  note.setAttribute('role', 'status'); host.dataset.testid = 'fsm-source-editor'; panel.prepend(toolbar, banner, note, host); panel.append(diagnostics);

  function find(previous = false) { if (rich && !rich.find(findInput.value, previous)) note.textContent = tr('sourceNoMatch'); else note.textContent = ''; }
  findInput.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); find(event.shiftKey); } else if (event.key === 'Escape') rich?.focus(); });

  function formatSource() {
    if (busy) return;
    try { options.onChange(formatFsmSource(options.getDocument().source)); sync(); }
    catch (error) { options.onError(error instanceof Error ? error.message : tr('invalid')); }
  }

  function minifySource() {
    if (busy) return;
    try { options.onChange(minifyFsmSource(options.getDocument().source)); sync(); }
    catch (error) { options.onError(error instanceof Error ? error.message : tr('invalid')); }
  }

  function renderBanner() {
    banner.replaceChildren();
    banner.dataset.testid = 'fsm-source-minified-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', tr('sourceMinifiedNotice'));
    const bannerBody = element(dom, 'div', undefined, 'nsp-fsm-source-banner-body');
    const bannerIcon = createSvgIcon(dom, 'code', { size: 18 });
    bannerIcon.classList.add('nsp-fsm-source-banner-icon');
    const bannerText = element(dom, 'span', tr('sourceMinifiedNotice'));
    bannerBody.append(bannerIcon, bannerText);
    bannerButton = button(dom, tr('sourceMinifiedAction'), () => formatSource(), { id: 'fsm-source-banner-format', icon: 'sparkles', primary: true });
    banner.append(bannerBody, bannerButton);
  }

  function renderToolbar() {
    formatButton = button(dom, tr('sourceFormat'), () => formatSource(), { id: 'fsm-source-format', icon: 'sparkles', primary: true });
    minifyButton = button(dom, tr('sourceMinify'), () => minifySource(), { id: 'fsm-source-minify', icon: 'code' });
    const divider1 = element(dom, 'span', undefined, 'nsp-fsm-toolbar-divider'); divider1.setAttribute('aria-hidden', 'true');
    const foldAllButton = button(dom, tr('sourceFoldAll'), () => rich?.fold(0), { id: 'fsm-source-fold-all', icon: 'fold' });
    const unfoldAllButton = button(dom, tr('sourceUnfoldAll'), () => rich?.unfold(), { id: 'fsm-source-unfold-all', icon: 'unfold' });
    const depthOneButton = button(dom, tr('sourceDepthOne'), () => rich?.fold(1), { id: 'fsm-source-depth-one', icon: 'list-tree' });
    const depthTwoButton = button(dom, tr('sourceDepthTwo'), () => rich?.fold(2), { id: 'fsm-source-depth-two', icon: 'list-tree' });
    const divider2 = element(dom, 'span', undefined, 'nsp-fsm-toolbar-divider'); divider2.setAttribute('aria-hidden', 'true');
    findInput.setAttribute('aria-label', tr('sourceFind'));
    const findPrevious = button(dom, tr('sourceFindPrevious'), () => find(true), { id: 'fsm-source-find-previous', icon: 'chevron-left' });
    const findNext = button(dom, tr('sourceFindNext'), () => find(), { id: 'fsm-source-find-next', icon: 'chevron-right' });
    advancedButtons = [foldAllButton, unfoldAllButton, depthOneButton, depthTwoButton, findPrevious, findNext];
    toolbar.replaceChildren(
      formatButton, minifyButton, divider1,
      foldAllButton, unfoldAllButton, depthOneButton, depthTwoButton, divider2,
      field(dom, tr('sourceFind'), findInput), findPrevious, findNext
    );
    renderBanner();
    sync();
  }

  function sync() {
    if (disposed) return; const draft = options.getDocument();
    if (fallback.value !== draft.source) fallback.value = draft.source;
    fallback.disabled = busy;
    formatButton && (formatButton.disabled = busy || !draft.valid);
    minifyButton && (minifyButton.disabled = busy || !draft.valid);
    bannerButton && (bannerButton.disabled = busy || !draft.valid);
    const minified = isMinifiedFsmSource(draft.source) && draft.valid;
    banner.hidden = !minified;
    for (const control of advancedButtons) control.disabled = busy || !rich;
    findInput.disabled = busy || !rich;
    diagnostics.hidden = draft.valid; diagnostics.setAttribute('aria-label', tr('sourceDiagnostics'));
    diagnostics.textContent = draft.diagnostics.map(item => item.message).join('\n');
    rich?.setSource(draft.source); rich?.setDiagnostics(draft.diagnostics); rich?.setBusy(busy);
  }

  async function ensure() {
    if (disposed || rich || loading || failed) return;
    loading = true; note.textContent = tr('sourceLoading');
    try {
      const { mountCodeMirrorSource } = await import('./studio-source-codemirror');
      if (disposed) return;
      const hadFocus = dom.activeElement === fallback || (panel.getRootNode() as ShadowRoot).activeElement === fallback;
      rich = mountCodeMirrorSource(host, { source: options.getDocument().source, locale, theme, label: tr('source'),
        onChange: next => { options.onChange(next); sync(); }, onUndo: options.onUndo, onRedo: options.onRedo,
        onFind: () => { findInput.focus(); findInput.select(); },
      });
      if (hadFocus) rich.view.dispatch({ selection: { anchor: fallback.selectionStart, head: fallback.selectionEnd } });
      fallback.hidden = true; note.textContent = ''; sync(); if (hadFocus) rich.focus();
    } catch { failed = true; note.textContent = tr('sourceUnavailable'); }
    finally { loading = false; }
  }

  renderToolbar();
  return { ensure, sync,
    setBusy(value: boolean) { if (busy === value) return; busy = value; sync(); },
    setTheme(value: 'light' | 'dark' | 'inherit') { theme = value; rich?.setTheme(value); },
    setLocale(value: 'en' | 'fr', translate: typeof tr) {
      locale = value; tr = translate; renderToolbar(); fallback.setAttribute('aria-label', tr('source')); rich?.setLocale(locale, tr('source'));
      if (loading) note.textContent = tr('sourceLoading'); else if (failed) note.textContent = tr('sourceUnavailable'); else if (note.textContent) note.textContent = tr('sourceNoMatch');
    },
    dispose() { if (disposed) return; disposed = true; rich?.dispose(); rich = undefined; },
  };
}
