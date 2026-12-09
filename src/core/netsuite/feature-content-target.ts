import type { FeatureContext } from '../feature-contract';
import { resolveSameOriginNetSuiteHttpsUrl } from './hosts';

export interface FeatureContentTarget {
  contentDocument: Document;
  expectedUrl: string;
  liveUrl: () => string;
}

export function resolveFeatureContentTarget(
  context: Partial<Pick<FeatureContext, 'uiAdapter' | 'url'>> | undefined,
  panelDocument: Document,
  supportsPath: (pathname: string) => boolean,
): FeatureContentTarget {
  const panelWindow = panelDocument.defaultView ?? window;
  const contextUrl = context?.url || panelWindow.location.href;
  const contentDocument = context?.uiAdapter?.contentDocument ?? panelDocument;
  const resolveSupportedUrl = (urlLike: string | null | undefined): URL | undefined => {
    const target = resolveSameOriginNetSuiteHttpsUrl(urlLike, contextUrl);
    return target && supportsPath(target.pathname) ? target : undefined;
  };
  const resolveContentUrl = (): URL | undefined => {
    try {
      const target = resolveSupportedUrl(contentDocument.location?.href);
      if (target) return target;
    } catch {
      // NetSuite Next can relax document.domain inside the embedded Classic
      // frame after the adapter captured its Document. DOM reads remain
      // available, while Document.location becomes protected by Chrome.
    }

    const hostDocument = context?.uiAdapter?.hostDocument;
    const classicFrame = hostDocument?.getElementById('classicIframe');
    if (!(classicFrame instanceof HTMLIFrameElement)) return undefined;
    return resolveSupportedUrl(classicFrame.getAttribute('src') || classicFrame.src);
  };
  const resolveHostUrl = (): URL | undefined => {
    try {
      const hostUrl = context?.uiAdapter?.hostDocument?.location?.href;
      if (!hostUrl) return undefined;
      const target = resolveSameOriginNetSuiteHttpsUrl(hostUrl, hostUrl);
      return target && supportsPath(target.pathname) ? target : undefined;
    } catch {
      return undefined;
    }
  };
  const contextTarget = resolveSupportedUrl(contextUrl);
  const expectedUrl = (context?.uiAdapter ? resolveContentUrl()?.href : undefined)
    ?? contextTarget?.href
    ?? resolveHostUrl()?.href
    ?? contextUrl;

  return {
    contentDocument,
    expectedUrl,
    liveUrl: context?.uiAdapter
      ? () => resolveContentUrl()?.href ?? resolveHostUrl()?.href ?? contextUrl
      : () => panelWindow.location.href,
  };
}
