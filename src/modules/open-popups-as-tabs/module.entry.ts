import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { browser } from 'wxt/browser';

export const MOVE_POPUP_TO_TAB_MESSAGE_ACTION = 'NSP_MOVE_POPUP_TO_TAB';

const AUTH_URL_PATTERNS = [
  /\/app\/login\//i,
  /\/login\//i,
  /\/saml\//i,
  /\/oauth2?\//i,
  /\/sso\//i,
  /\/mfa\//i,
  /\/pages\/customerlogin\.jsp/i,
  /tbawebflow/i,
  /securityquestions\.nl/i,
  /passwordexpired\.nl/i,
  /authenticaterole\.nl/i,
  /changepassword\.nl/i,
  /loginchallenge/i,
  /accounts\.google\.com/i,
  /login\.microsoftonline\.com/i,
  /auth0\.com/i,
  /okta\.com/i,
  /onelogin\.com/i,
  /pingidentity\.com/i,
  /identity\.oraclecloud\.com/i,
];

const AUTH_TARGET_NAMES = new Set(['_oauth', 'oauth', 'auth', 'login', 'mfa', 'sso']);

const POPUP_FEATURES_PATTERN = /(?:width|height|left|top|resizable|scrollbars|location=no|status=no|toolbar=no|menubar=no)/i;

const ONCLICK_OPEN_PATTERN = /(?:window\.open|nlOpenWindow|open)\s*\(\s*['"]([^'"]+)['"](?:\s*,\s*['"]([^'"]*)['"])?(?:\s*,\s*['"]([^'"]*)['"])?/i;

export function isAuthenticationUrl(urlLike: string | URL | null | undefined): boolean {
  if (!urlLike) return false;
  const str = typeof urlLike === 'string' ? urlLike : urlLike.toString();
  return AUTH_URL_PATTERNS.some((pattern) => pattern.test(str));
}

export function isAuthenticationTarget(target: string | null | undefined): boolean {
  if (!target) return false;
  return AUTH_TARGET_NAMES.has(target.trim().toLowerCase());
}

export function shouldConvertPopupToTab(
  urlLike: string | URL | null | undefined,
  target?: string | null,
  features?: string | null,
): boolean {
  if (isAuthenticationUrl(urlLike) || isAuthenticationTarget(target)) {
    return false;
  }

  if (features && typeof features === 'string' && POPUP_FEATURES_PATTERN.test(features)) {
    return true;
  }

  return false;
}

export function parseOnclickPopupCall(onclickText: string | null | undefined): {
  url: string;
  target?: string;
  features?: string;
} | null {
  if (!onclickText) return null;
  const match = onclickText.match(ONCLICK_OPEN_PATTERN);
  if (!match) return null;
  return {
    url: match[1],
    target: match[2] || undefined,
    features: match[3] || undefined,
  };
}

export function isNetSuiteStandalonePopupWindow(win: Window = window): boolean {
  try {
    if (win.top !== win) return false;
    if (win.toolbar?.visible === true || win.locationbar?.visible === true || win.menubar?.visible === true) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function requestMovePopupToTab(): Promise<boolean> {
  try {
    const response = await browser.runtime.sendMessage({
      action: MOVE_POPUP_TO_TAB_MESSAGE_ACTION,
    });
    return Boolean(response && typeof response === 'object' && (response as { ok?: boolean }).ok);
  } catch {
    return false;
  }
}

class OpenPopupsAsTabsService {
  private originalOpen: typeof window.open | undefined;
  private clickHandler: ((event: MouseEvent) => void) | undefined;
  private attachedWindow: Window | undefined;
  private attachedDocument: Document | undefined;

  attach(context: FeatureContext): void {
    this.detach();

    const win = (context.uiAdapter?.hostDocument?.defaultView ?? window) as Window;
    const doc = context.uiAdapter?.contentDocument ?? win.document;

    this.attachedWindow = win;
    this.attachedDocument = doc;

    // 1. Monkey-patch window.open
    const orig = win.open;
    this.originalOpen = orig;
    win.open = function (
      url?: string | URL,
      target?: string,
      features?: string,
    ): WindowProxy | null {
      if (shouldConvertPopupToTab(url, target, features)) {
        return orig.call(win, url, '_blank');
      }
      return orig.call(win, url, target, features);
    };

    // 2. Intercept DOM clicks on popup triggers
    this.clickHandler = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target) return;

      const trigger = target.closest<HTMLElement>('a[onclick], button[onclick], input[type="button"][onclick], [onclick]');
      if (!trigger) return;

      const onclickAttr = trigger.getAttribute('onclick');
      const parsed = parseOnclickPopupCall(onclickAttr);
      if (!parsed) return;

      if (shouldConvertPopupToTab(parsed.url, parsed.target, parsed.features)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        win.open(parsed.url, '_blank');
      }
    };

    doc.addEventListener('click', this.clickHandler, true);

    // 3. Fallback: if running inside a standalone popup window that isn't auth, request move to tab
    if (isNetSuiteStandalonePopupWindow(win) && !isAuthenticationUrl(win.location?.href)) {
      requestMovePopupToTab().catch(() => undefined);
    }
  }

  detach(): void {
    if (this.attachedWindow && this.originalOpen) {
      this.attachedWindow.open = this.originalOpen;
      this.originalOpen = undefined;
    }

    if (this.attachedDocument && this.clickHandler) {
      this.attachedDocument.removeEventListener('click', this.clickHandler, true);
      this.clickHandler = undefined;
    }

    this.attachedWindow = undefined;
    this.attachedDocument = undefined;
  }
}

const service = new OpenPopupsAsTabsService();

export const entry: FeatureEntry = {
  onEnable(context: FeatureContext) {
    service.attach(context);
  },
  onPageLoad(context: FeatureContext) {
    service.attach(context);
  },
  onDisable() {
    service.detach();
  },
};

export default entry;
