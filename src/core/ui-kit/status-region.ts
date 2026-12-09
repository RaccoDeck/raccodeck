export interface StatusRegionOptions {
  className?: string;
  document?: Document;
  initialText?: string;
  tagName?: 'div' | 'footer' | 'p' | 'span';
}

export interface StatusRegion {
  element: HTMLElement;
  setBusy: (busy: boolean) => void;
  setText: (text: string, options?: { busy?: boolean }) => void;
}

export function createStatusRegion(options: StatusRegionOptions = {}): StatusRegion {
  const ownerDocument = options.document ?? document;
  const element = ownerDocument.createElement(options.tagName ?? 'p');
  if (options.className) element.className = options.className;
  element.setAttribute('role', 'status');
  element.setAttribute('aria-live', 'polite');
  element.setAttribute('aria-atomic', 'true');
  element.setAttribute('aria-busy', 'false');
  element.textContent = options.initialText ?? '';

  const setBusy = (busy: boolean) => {
    element.setAttribute('aria-busy', busy ? 'true' : 'false');
  };

  return {
    element,
    setBusy,
    setText(text, nextOptions = {}) {
      element.textContent = text;
      if (nextOptions.busy !== undefined) setBusy(nextOptions.busy);
    },
  };
}
