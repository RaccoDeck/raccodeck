import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { subscribeDomMutations } from '../../core/observer/observer-bus';

export const NEW_TAB_CLASS = 'nsp-script-editor-new-tab-btn';
export const FILE_RECORD_CLASS = 'nsp-script-editor-file-record-btn';

class ScriptEditorNewTabEntry implements FeatureEntry {
  private unsubscribe: (() => void) | undefined;
  private targetDocument: Document | undefined;

  private extractEditUrl(onclickAttr: string | null, currentUrl: string): string | null {
    if (!onclickAttr) return null;
    const match = onclickAttr.match(/nlOpenWindow\s*\(\s*['"]([^'"]+)['"]/);
    return resolveSameOriginNetSuiteHttpsUrl(match?.[1], currentUrl)?.href ?? null;
  }

  private extractFileId(editUrl: string): string | null {
    try {
      const parsed = new URL(editUrl);
      const id = parsed.searchParams.get('id')?.trim();
      return id && /^\d+$/.test(id) ? id : null;
    } catch {
      return null;
    }
  }

  private extractFileRecordUrl(editUrl: string, currentUrl: string): string | null {
    const fileId = this.extractFileId(editUrl);
    if (!fileId) return null;
    const pathAndQuery = `/app/common/media/mediaitem.nl?uploadrectype=script&id=${encodeURIComponent(fileId)}`;
    return resolveSameOriginNetSuiteHttpsUrl(pathAndQuery, currentUrl)?.href ?? null;
  }

  private isScriptViewPage(targetDocument: Document, currentUrl: string): boolean {
    let url: URL;
    try {
      url = new URL(currentUrl);
    } catch {
      return false;
    }

    const pathname = url.pathname.toLowerCase();
    const isScriptRoute =
      pathname.endsWith('/app/common/scripting/script.nl') ||
      pathname.includes('/app/common/scripting/script.nl');
    if (!isScriptRoute) return false;

    const scriptId = url.searchParams.get('id')?.trim();
    if (!scriptId) return false;

    const isEditParam =
      url.searchParams.get('e')?.toLowerCase() === 't' ||
      url.searchParams.get('edit')?.toLowerCase() === 't' ||
      pathname.endsWith('/edit');
    if (isEditParam) return false;

    const hasEditInput = targetDocument.querySelector(
      'input[name="e"][value="T" i], input[name="edit"][value="T" i]',
    );
    if (hasEditInput) return false;

    return true;
  }

  private getEffectiveUrl(targetDocument: Document, fallbackUrl: string): string {
    try {
      const docHref = targetDocument.location?.href;
      if (docHref && docHref.startsWith('https:') && docHref !== 'about:blank') {
        return docHref;
      }
    } catch {
      // Ignore cross-origin frame access restrictions
    }
    return fallbackUrl;
  }

  private injectLinks(targetDocument: Document, currentUrl: string) {
    const editLinks = targetDocument.querySelectorAll<HTMLAnchorElement>('a[onclick*="edittextmediaitem.nl"]');
    const isScriptView = this.isScriptViewPage(targetDocument, currentUrl);

    for (const editLink of Array.from(editLinks)) {
      const parent = editLink.parentNode;
      if (!parent) continue;

      const editUrl = this.extractEditUrl(editLink.getAttribute('onclick'), currentUrl);
      if (!editUrl) continue;

      let newTabLink = editLink.nextElementSibling?.classList.contains(NEW_TAB_CLASS)
        ? (editLink.nextElementSibling as HTMLAnchorElement)
        : null;

      if (!newTabLink) {
        newTabLink = targetDocument.createElement('a');
        newTabLink.href = editUrl;
        newTabLink.target = '_blank';
        newTabLink.rel = 'noopener noreferrer';
        newTabLink.className = `${editLink.className || ''} ${NEW_TAB_CLASS}`.trim();
        newTabLink.textContent = 'Open in new tab';
        newTabLink.style.marginLeft = '8px';
        parent.insertBefore(newTabLink, editLink.nextSibling);
      } else {
        newTabLink.href = editUrl;
      }

      if (isScriptView) {
        const fileRecordUrl = this.extractFileRecordUrl(editUrl, currentUrl);
        if (fileRecordUrl) {
          let fileRecordLink = newTabLink.nextElementSibling?.classList.contains(FILE_RECORD_CLASS)
            ? (newTabLink.nextElementSibling as HTMLAnchorElement)
            : null;

          if (!fileRecordLink) {
            fileRecordLink = targetDocument.createElement('a');
            fileRecordLink.href = fileRecordUrl;
            fileRecordLink.target = '_blank';
            fileRecordLink.rel = 'noopener noreferrer';
            fileRecordLink.className = `${editLink.className || ''} ${FILE_RECORD_CLASS}`.trim();
            fileRecordLink.textContent = 'Open File Record';
            fileRecordLink.style.marginLeft = '8px';
            parent.insertBefore(fileRecordLink, newTabLink.nextSibling);
          } else {
            fileRecordLink.href = fileRecordUrl;
          }
        }
      }
    }
  }

  private mount(context: FeatureContext): void {
    void this.onDisable();
    const targetDocument = context.uiAdapter?.contentDocument ?? document;
    this.targetDocument = targetDocument;
    const url = this.getEffectiveUrl(targetDocument, context.url);
    this.injectLinks(targetDocument, url);
    this.unsubscribe = subscribeDomMutations(
      'script-editor-new-tab',
      () => {
        const liveUrl = this.getEffectiveUrl(targetDocument, context.url);
        this.injectLinks(targetDocument, liveUrl);
      },
      targetDocument.documentElement,
    );
  }

  async onEnable(context: FeatureContext): Promise<void> {
    this.mount(context);
  }

  async onPageLoad(context: FeatureContext): Promise<void> {
    this.mount(context);
  }

  async onDisable(): Promise<void> {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = undefined;
    }
    this.targetDocument
      ?.querySelectorAll(`.${NEW_TAB_CLASS}, .${FILE_RECORD_CLASS}`)
      .forEach((el) => el.remove());
    this.targetDocument = undefined;
  }
}

export default new ScriptEditorNewTabEntry();
