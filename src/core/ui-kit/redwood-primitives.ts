import type { IconName } from '../icons/icon-registry';
import { createSvgIcon } from '../icons/svg-icon';
import { createStatusRegion, type StatusRegion } from './status-region';

export type RedwoodButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type RedwoodStatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface RedwoodButtonOptions {
  busy?: boolean;
  className?: string;
  disabled?: boolean;
  icon?: IconName;
  iconOnly?: boolean;
  id?: string;
  label: string;
  title?: string;
  variant?: RedwoodButtonVariant;
}

export interface RedwoodFieldOptions {
  className?: string;
  control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  description?: string;
  error?: string;
  label: string;
}

export interface RedwoodField {
  element: HTMLLabelElement;
  setError: (error?: string) => void;
}

export interface RedwoodStatus extends StatusRegion {
  setTone: (tone: RedwoodStatusTone) => void;
}

export { redwoodPrimitiveCss } from './redwood-primitive-styles';

export function createRedwoodButton(
  document: Document,
  options: RedwoodButtonOptions,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = ['nsp-rds-button', options.className].filter(Boolean).join(' ');
  button.dataset.nspComponent = 'button';
  button.dataset.variant = options.variant ?? 'secondary';
  if (options.id) button.id = options.id;
  if (options.title) button.title = options.title;
  button.disabled = Boolean(options.disabled || options.busy);
  button.setAttribute('aria-busy', String(Boolean(options.busy)));
  if (options.iconOnly) {
    button.dataset.iconOnly = 'true';
    button.setAttribute('aria-label', options.label);
  }
  if (options.icon) {
    const icon = createSvgIcon(document, options.busy ? 'spinner' : options.icon, { size: 16 });
    if (options.busy) icon.classList.add('nsp-rds-button-spinner');
    button.append(icon);
  }
  if (!options.iconOnly) {
    const label = document.createElement('span');
    label.dataset.nspButtonLabel = '1';
    label.textContent = options.label;
    button.append(label);
  }
  return button;
}

export function setRedwoodButtonLabel(button: HTMLButtonElement, label: string): void {
  const labelElement = button.querySelector<HTMLElement>('[data-nsp-button-label]');
  if (labelElement) labelElement.textContent = label;
  else if (button.dataset.iconOnly === 'true') button.setAttribute('aria-label', label);
}

export function createRedwoodField(document: Document, options: RedwoodFieldOptions): RedwoodField {
  const element = document.createElement('label');
  element.className = ['nsp-rds-field', options.className].filter(Boolean).join(' ');
  element.dataset.nspComponent = 'field';
  const label = document.createElement('span');
  label.className = 'nsp-rds-field-label';
  label.textContent = options.label;
  element.append(label, options.control);
  if (options.description) {
    const description = document.createElement('span');
    description.className = 'nsp-rds-field-help';
    description.textContent = options.description;
    element.append(description);
  }
  const error = document.createElement('span');
  error.className = 'nsp-rds-field-error';
  error.setAttribute('aria-live', 'polite');
  element.append(error);
  const setError = (message = '') => {
    error.textContent = message;
    element.dataset.invalid = String(Boolean(message));
    options.control.setAttribute('aria-invalid', String(Boolean(message)));
  };
  setError(options.error);
  return { element, setError };
}

export function createRedwoodBadge(
  document: Document,
  label: string,
  tone: RedwoodStatusTone = 'neutral',
): HTMLSpanElement {
  const badge = document.createElement('span');
  badge.className = 'nsp-rds-badge';
  badge.dataset.nspComponent = 'badge';
  badge.dataset.tone = tone;
  badge.textContent = label;
  return badge;
}

export function createRedwoodStatus(
  document: Document,
  text = '',
  tone: RedwoodStatusTone = 'neutral',
  className = '',
  tagName: 'div' | 'footer' | 'p' | 'span' = 'p',
): RedwoodStatus {
  const status = createStatusRegion({
    className: ['nsp-rds-status', className].filter(Boolean).join(' '),
    document,
    initialText: text,
    tagName,
  });
  status.element.dataset.nspComponent = 'status';
  const setTone = (nextTone: RedwoodStatusTone) => {
    status.element.dataset.tone = nextTone;
  };
  setTone(tone);
  return { ...status, setTone };
}
