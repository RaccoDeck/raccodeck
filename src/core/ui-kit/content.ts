/** Appends a muted label/value metric in the parent element's owning document. */
export function appendMetric(parent: HTMLElement, label: string, value: string | number): HTMLParagraphElement {
  const metric = parent.ownerDocument.createElement('p');
  metric.className = 'muted';
  metric.textContent = `${label}: ${value}`;
  parent.appendChild(metric);
  return metric;
}

/** Creates and appends a text-only element in the parent document. */
export function appendText(
  parent: HTMLElement,
  tagName: keyof HTMLElementTagNameMap,
  text: string,
  className?: string,
): HTMLElement {
  const element = parent.ownerDocument.createElement(tagName);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

/** Creates a definition-list metric in an explicit owner document. */
export function createDefinitionMetric(ownerDocument: Document, label: string, value: string): HTMLElement {
  const item = ownerDocument.createElement('div');
  const term = ownerDocument.createElement('dt');
  term.textContent = label;
  const definition = ownerDocument.createElement('dd');
  definition.textContent = value;
  item.append(term, definition);
  return item;
}

export interface CopyButtonOptions extends CopyTextOptions {
  disabled?: boolean;
  onCopied?: () => void;
  onError?: (error: unknown) => void;
}

/** Appends a document-scoped copy button with an optional explicit clipboard policy. */
export function appendCopyButton(
  parent: HTMLElement,
  label: string,
  value: () => string,
  options: boolean | CopyButtonOptions = false,
): HTMLButtonElement {
  const resolved = typeof options === 'boolean' ? { disabled: options } : options;
  const button = parent.ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.disabled = resolved.disabled ?? false;
  button.addEventListener('click', async () => {
    try {
      await copyTextToClipboard(value(), parent.ownerDocument, resolved);
      resolved.onCopied?.();
    } catch (error) {
      resolved.onError?.(error);
    }
  });
  parent.appendChild(button);
  return button;
}
import { copyTextToClipboard, type CopyTextOptions } from '../dom/clipboard';
