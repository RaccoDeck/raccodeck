import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';

const CONTAINER_ID = 'nsp-quick-search-container';
const STAR_CLASS = 'nsp-qsc-star';
const DEFAULT_QUICK_LINKS = ['Customer', 'Item', 'Time', 'Transaction'] as const;

interface SearchTypeLink {
  anchor: HTMLAnchorElement;
  href: string;
}

function parseNetSuitePageUrl(urlLike: string): URL | null {
  try {
    const url = new URL(urlLike);
    if (url.protocol !== 'https:' || !isNetSuiteHostname(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

function getSafeSameOriginHref(anchor: HTMLAnchorElement, pageUrl: URL): string | null {
  const rawHref = anchor.getAttribute('href');
  if (!rawHref) return null;
  try {
    const url = new URL(rawHref, pageUrl);
    if (url.protocol !== 'https:' || url.origin !== pageUrl.origin || !isNetSuiteHostname(url.hostname)) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

class QuickSearchCreationEntry implements FeatureEntry {
  private activeContentDocument: Document = document;
  private activeContentWindow: Window = window;
  private containerEl?: HTMLElement;
  private originalLinks = new Map<string, SearchTypeLink>();
  private activeQuickLinks = new Set<string>();
  private removeListeners: Array<() => void> = [];

  private listen(target: EventTarget, type: string, listener: EventListener): void {
    target.addEventListener(type, listener);
    this.removeListeners.push(() => target.removeEventListener(type, listener));
  }

  private createQuickLink(name: string, href: string): HTMLAnchorElement {
    const link = this.activeContentDocument.createElement('a');
    link.className = 'nsp-quick-search-link';
    link.dataset.name = name;
    link.href = href;
    link.textContent = name;
    link.style.marginRight = '10px';
    return link;
  }

  private cleanup(): void {
    for (const removeListener of this.removeListeners.splice(0)) removeListener();
    this.containerEl?.remove();
    this.containerEl = undefined;
    this.activeContentDocument.querySelectorAll(`.${STAR_CLASS}`).forEach((star) => star.remove());
    this.originalLinks.clear();
    this.activeQuickLinks.clear();
  }

  async onPageLoad(context: FeatureContext): Promise<void> {
    this.cleanup();
    this.activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    this.activeContentWindow = this.activeContentDocument.defaultView ?? window;

    const pageUrl = parseNetSuitePageUrl(context.url);
    if (!pageUrl || pageUrl.pathname !== '/app/common/search/search.nl') return;

    const pageTitle = this.activeContentDocument.querySelector<HTMLElement>('.pt_title')
      ?.innerText.trim().toLowerCase() ?? '';
    if (pageUrl.searchParams.get('cu') !== 'T' && pageTitle !== 'search') return;

    const links = Array.from(this.activeContentDocument.querySelectorAll<HTMLAnchorElement>('#__tab a'))
      .flatMap((anchor): Array<[string, SearchTypeLink]> => {
        const name = anchor.innerText.trim();
        const href = getSafeSameOriginHref(anchor, pageUrl);
        return name && href ? [[name, { anchor, href }]] : [];
      });
    if (links.length === 0) return;

    this.originalLinks = new Map(links);
    this.activeQuickLinks = new Set(DEFAULT_QUICK_LINKS);

    const container = this.activeContentDocument.createElement('div');
    container.id = CONTAINER_ID;
    container.style.marginBottom = '15px';

    const label = this.activeContentDocument.createElement('label');
    label.htmlFor = 'nsp-find-search';
    label.style.fontWeight = 'bold';
    label.style.marginRight = '5px';
    label.textContent = 'Search Type:';

    const input = this.activeContentDocument.createElement('input');
    input.id = 'nsp-find-search';
    input.name = 'nsp-find-search';
    input.setAttribute('list', 'nsp-search-types');
    input.placeholder = 'Filter Record Type...';

    const datalist = this.activeContentDocument.createElement('datalist');
    datalist.id = 'nsp-search-types';

    const quickLinks = this.activeContentDocument.createElement('div');
    quickLinks.id = 'nsp-quick-search-links';
    quickLinks.style.marginTop = '5px';
    const quickLinksLabel = this.activeContentDocument.createElement('strong');
    quickLinksLabel.textContent = 'Quick Links:';
    const linksWrapper = this.activeContentDocument.createElement('span');
    linksWrapper.className = 'links-wrapper';
    quickLinks.append(quickLinksLabel, this.activeContentDocument.createTextNode(' '), linksWrapper);

    for (const [name, link] of links) {
      const option = this.activeContentDocument.createElement('option');
      option.value = name;
      option.textContent = name;
      datalist.appendChild(option);

      if (this.activeQuickLinks.has(name)) {
        linksWrapper.appendChild(this.createQuickLink(name, link.href));
      }

      const star = this.activeContentDocument.createElement('span');
      star.className = STAR_CLASS;
      star.dataset.name = name;
      star.style.cursor = 'pointer';
      star.style.marginLeft = '5px';
      star.textContent = this.activeQuickLinks.has(name) ? '★' : '☆';
      link.anchor.insertAdjacentElement('afterend', star);

      this.listen(star, 'click', () => {
        if (this.activeQuickLinks.has(name)) {
          this.activeQuickLinks.delete(name);
          star.textContent = '☆';
          Array.from(linksWrapper.querySelectorAll<HTMLAnchorElement>('.nsp-quick-search-link'))
            .find((candidate) => candidate.dataset.name === name)
            ?.remove();
        } else {
          this.activeQuickLinks.add(name);
          star.textContent = '★';
          linksWrapper.appendChild(this.createQuickLink(name, link.href));
        }
      });
    }

    container.append(label, input, datalist, quickLinks);
    const title = this.activeContentDocument.getElementById('div__pt_title');
    if (!title?.parentNode) {
      this.cleanup();
      return;
    }
    title.parentNode.insertBefore(container, title.nextSibling);
    this.containerEl = container;

    this.listen(input, 'change', () => {
      const selected = this.originalLinks.get(input.value);
      if (selected) this.activeContentWindow.location.assign(selected.href);
    });
  }

  async onDisable(): Promise<void> {
    this.cleanup();
  }
}

export default new QuickSearchCreationEntry();
