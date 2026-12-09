import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { exposeConsoleModules } from '../../core/page-bridge/page-bridge';
import { sha256Hex } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  beginHighRiskAction,
  completeHighRiskAction,
} from '../../core/storage/write-power-mode';

class ConsoleModuleLoaderEntry implements FeatureEntry {
  async onAction(context: FeatureContext): Promise<void> {
    const hostDocument = context.uiAdapter?.hostDocument ?? document;
    const pageUrl = context.url || hostDocument.location?.href || location.href;
    const visiblePageUrl = hostDocument.location?.href ?? pageUrl;
    const role = buildFeatureExclusionContext(pageUrl, hostDocument).role;
    const safeguards = {
      backup: { hash: 'not-applicable' as const, state: 'not-applicable' as const },
      dryRun: 'not-applicable' as const,
      payload: {
        hash: `sha256:${sha256Hex('N/currentRecord,N/record')}` as const,
        marker: 'console-modules:currentrecord-record',
      },
    };
    let intent: Awaited<ReturnType<typeof beginHighRiskAction>>;
    try {
      intent = await beginHighRiskAction({
        actionId: 'expose-console-modules',
        featureId: 'console-module-loader',
        operation: 'consoleModulesExpose',
        pageUrl,
        result: 'Console module exposure intent recorded; outcome pending.',
        riskLevel: 'debug',
        role,
        safeguards,
        target: 'window.console.N',
        targetUrl: pageUrl,
      });
    } catch (error) {
      console.error(error);
      return;
    }
    if ((hostDocument.location?.href ?? pageUrl) !== visiblePageUrl) {
      await completeHighRiskAction(intent, {
        result: 'Console module exposure blocked because the page changed.',
        status: 'blocked',
      }).catch(console.error);
      return;
    }
    try {
      const result = await exposeConsoleModules();
      const error = result.ok ? undefined : result.error || 'Console module exposure failed.';
      if ((hostDocument.location?.href ?? pageUrl) !== visiblePageUrl) {
        await completeHighRiskAction(intent, {
          result: 'Console module exposure finished after the page changed.',
          status: 'cancelled',
        }).catch(console.error);
        return;
      }
      const succeeded = result.ok && result.data === true;
      const status = succeeded ? 'success' : /timed out|timeout/i.test(error ?? '') ? 'timeout' : 'error';
      await completeHighRiskAction(intent, {
        result: status === 'success'
          ? 'Console modules exposed.'
          : status === 'timeout'
            ? 'Console module exposure timed out.'
            : 'Console module exposure failed.',
        status,
      }).catch(console.error);
      if (!result.ok) console.error(error);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Console module exposure failed.';
      const status = /timed out|timeout/i.test(message) ? 'timeout' : 'error';
      await completeHighRiskAction(intent, {
        result: status === 'timeout'
          ? 'Console module exposure timed out.'
          : 'Console module exposure failed.',
        status,
      }).catch(console.error);
      console.error(error);
    }
  }
}

export default new ConsoleModuleLoaderEntry();
