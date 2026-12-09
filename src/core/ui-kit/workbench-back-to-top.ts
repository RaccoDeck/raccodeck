import type { LifecycleScope } from '../lifecycle-scope';
import { prefersReducedMotion } from './motion';
import { applyOverlayLayer, OVERLAY_LAYER } from './overlay-layer-manager';
import { createRedwoodButton, setRedwoodButtonLabel } from './redwood-primitives';

export interface WorkbenchBackToTopOptions {
  /** Positioned Workbench main, outside its independently scrolling stage. */
  container: HTMLElement;
  stage: HTMLElement;
  /** An extension-owned, programmatically focusable feature heading. */
  focusTarget: HTMLElement;
  scope: LifecycleScope;
  label: string;
}

export interface WorkbenchBackToTop {
  setLabel(label: string): void;
  dispose(): void;
}

/** A shell-owned control; never scrolls the host page, rail or nested tables. */
export function installWorkbenchBackToTop(options: WorkbenchBackToTopOptions): WorkbenchBackToTop {
  const { container, stage, focusTarget, scope } = options;
  if (scope.signal.aborted) return { setLabel() {}, dispose() {} };

  const doc = container.ownerDocument;
  const view = doc.defaultView;
  const button = createRedwoodButton(doc, {
    className: 'nsp-workbench-back-top',
    disabled: true,
    icon: 'chevron-down',
    iconOnly: true,
    label: options.label,
    title: options.label,
    variant: 'secondary',
  });
  button.dataset.nspWorkbenchBackTop = '1';
  button.hidden = true;
  button.tabIndex = -1;
  container.append(button);
  const releaseLayer = applyOverlayLayer(button, OVERLAY_LAYER.panel);
  let disposed = false;

  const isCurrent = (): boolean => !disposed && !scope.signal.aborted &&
    container.isConnected && stage.isConnected && container.contains(stage) && button.isConnected;
  const focusStart = (): void => {
    if (focusTarget.isConnected) focusTarget.focus({ preventScroll: true });
  };
  const update = (): void => {
    if (disposed || scope.signal.aborted) return;
    const visible = isCurrent() && stage.scrollTop > 160;
    if (!visible && (button.getRootNode() as Document | ShadowRoot).activeElement === button) focusStart();
    if (button.hidden !== !visible) button.hidden = !visible;
    if (button.disabled !== !visible) button.disabled = !visible;
    if (button.tabIndex !== (visible ? 0 : -1)) button.tabIndex = visible ? 0 : -1;
    if (!visible) return;

    // Client edges exclude native scrollbars, including a left-hand RTL gutter.
    const outer = container.getBoundingClientRect();
    const inner = stage.getBoundingClientRect();
    const right = outer.left + container.clientLeft + container.clientWidth -
      (inner.left + stage.clientLeft + stage.clientWidth);
    const bottom = outer.top + container.clientTop + container.clientHeight -
      (inner.top + stage.clientTop + stage.clientHeight);
    const rightInset = `${Math.max(0, right) + 16}px`;
    const bottomInset = `${Math.max(0, bottom) + 16}px`;
    if (button.style.right !== rightInset) button.style.right = rightInset;
    if (button.style.bottom !== bottomInset) button.style.bottom = bottomInset;
  };
  const onScroll = (event: Event): void => {
    if (event.target === stage) update();
  };
  const onClick = (): void => {
    if (!isCurrent() || button.disabled) return;
    // Move focus before hiding the control, without moving any ancestor scroller.
    focusStart();
    stage.scrollTo({
      top: 0,
      left: stage.scrollLeft,
      behavior: view && prefersReducedMotion(view) ? 'auto' : 'smooth',
    });
    update();
  };
  button.addEventListener('click', onClick);
  stage.addEventListener('scroll', onScroll, { passive: true });
  view?.addEventListener('resize', update, { passive: true });
  const resizeObserver = view?.ResizeObserver ? new view.ResizeObserver(update) : undefined;
  resizeObserver?.observe(stage);
  resizeObserver?.observe(container);

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    button.disabled = true;
    button.hidden = true;
    button.tabIndex = -1;
    button.removeEventListener('click', onClick);
    stage.removeEventListener('scroll', onScroll);
    view?.removeEventListener('resize', update);
    scope.signal.removeEventListener('abort', dispose);
    resizeObserver?.disconnect();
    releaseLayer();
    button.remove();
  };
  scope.signal.addEventListener('abort', dispose, { once: true });
  scope.add(dispose);
  if (scope.signal.aborted) dispose();
  update();
  return {
    setLabel(label) {
      if (disposed || scope.signal.aborted) return;
      setRedwoodButtonLabel(button, label);
      button.title = label;
    },
    dispose,
  };
}
