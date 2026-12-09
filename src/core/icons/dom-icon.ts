import type { IconName } from './icon-registry';
import { createSvgIcon } from './svg-icon';

/** Reusable composition helpers: icon is decorative, label remains accessible text. */
export function replaceWithIconAndText(target: HTMLElement, icon: IconName, text: string, size = 16): void {
  target.replaceChildren(createSvgIcon(target.ownerDocument, icon, { size }), target.ownerDocument.createTextNode(` ${text}`));
}

export function appendDecorativeIcon(target: HTMLElement, icon: IconName, size = 16): SVGSVGElement {
  const element = createSvgIcon(target.ownerDocument, icon, { size });
  target.append(element);
  return element;
}
