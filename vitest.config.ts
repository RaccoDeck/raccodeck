import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

interface CoverageScopeConfig {
  include: string[];
  version: 1;
}

const coverageScope = JSON.parse(
  readFileSync(new URL('./config/coverage-scope.json', import.meta.url), 'utf8'),
) as CoverageScopeConfig;

if (
  coverageScope.version !== 1
  || !Array.isArray(coverageScope.include)
  || !coverageScope.include.every((entry) => typeof entry === 'string' && entry.length > 0)
) {
  throw new Error('config/coverage-scope.json is invalid.');
}

const sortedCoverageScope = [...new Set(coverageScope.include)].sort();
if (
  sortedCoverageScope.length !== coverageScope.include.length
  || sortedCoverageScope.some((entry, index) => entry !== coverageScope.include[index])
) {
  throw new Error('config/coverage-scope.json include must be sorted and unique.');
}

export default defineConfig({
  define: {
    __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify('production'),
  },
  test: {
    // This suite mounts sizeable NetSuite DOM fixtures. Four isolated workers
    // keep a full local run responsive without weakening per-file isolation.
    pool: 'forks',
    maxWorkers: 4,
    include: ['tests/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    // Tests simulate NetSuite pages with happyDOM.setURL(). Block browser-style
    // navigations so fixture URLs never become real DNS/network requests.
    environmentOptions: {
      happyDOM: {
        settings: {
          navigation: {
            disableChildFrameNavigation: true,
            disableChildPageNavigation: true,
            disableMainFrameNavigation: true,
          },
        },
      },
    },
    coverage: {
      provider: 'v8',
      reportsDirectory: 'coverage/unit',
      reporter: ['text', 'json-summary'],
      include: sortedCoverageScope,
    },
  },
});
