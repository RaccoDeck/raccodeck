import { describe, expect, it, vi } from 'vitest';
import { sha256Hex16 } from '../src/core/security/hash';
import { hashSettingsTransferPayload } from '../src/core/storage/settings-transfer';
import { hashFileWriteContents } from '../src/core/write/file-write-audit';
import { hashBulkExecutionManifest } from '../src/modules/bulk-admin-studio/module.entry';
import { hashSuiteRunnerSource } from '../src/modules/suite-runner-gated/module.entry';

vi.mock('wxt/browser', () => ({ browser: {} }));

describe('security hashes', () => {
  it('uses SHA-256 truncated to 16 lowercase hex characters', () => {
    expect(sha256Hex16('abc')).toBe('ba7816bf8f01cfea');
    for (const value of [
      hashFileWriteContents('file contents'),
      hashBulkExecutionManifest('execution manifest'),
      hashSuiteRunnerSource('suitescript2\nreturn true;'),
      hashSettingsTransferPayload('{"schemaVersion":1}'),
    ]) {
      expect(value).toMatch(/^[a-f0-9]{16}$/);
    }
  });
});
