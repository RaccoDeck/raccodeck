export interface NetSuiteButtonOptions {
  disabled?: boolean;
  id?: string;
  label: string;
  title?: string;
}

export function createNetSuiteButton(
  options: NetSuiteButtonOptions,
  ownerDocument: Document = document,
): HTMLButtonElement {
  const button = ownerDocument.createElement('button');
  button.type = 'button';
  if (options.id) button.id = options.id;
  button.className = 'uir-button';
  button.setAttribute('data-button-type', 'default');
  button.setAttribute('data-with-icon', 'false');
  button.setAttribute('data-with-label', 'true');
  if (options.title) button.title = options.title;
  button.disabled = Boolean(options.disabled);

  const label = ownerDocument.createElement('span');
  label.className = 'uir-button-label';
  label.textContent = options.label;
  button.appendChild(label);

  return button;
}

export function styleAnchorAsNetSuiteButton(anchor: HTMLAnchorElement, label?: string): void {
  if (anchor.dataset.nspStyledButton === '1') return;

  anchor.classList.remove('dottedlink');
  anchor.classList.add('uir-button');
  anchor.dataset.buttonType = 'default';
  anchor.dataset.withIcon = 'false';
  anchor.dataset.withLabel = 'true';
  anchor.dataset.nspStyledButton = '1';
  anchor.setAttribute('role', 'button');

  const text = (label || anchor.textContent || anchor.title || 'Open').trim();
  anchor.textContent = '';
  const span = anchor.ownerDocument.createElement('span');
  span.className = 'uir-button-label';
  span.textContent = text;
  anchor.appendChild(span);
}
