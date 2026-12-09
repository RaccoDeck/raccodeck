// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { NativeIconCatalogStorageMutationExecutor, parseNativeIconSprite } from '../src/core/icons/native-icon-catalog';

describe('native icon sprite parser', () => {
  it('accepts normalized 24px geometry only', () => {
    const result = parseNativeIconSprite('<svg xmlns="http://www.w3.org/2000/svg"><symbol id="search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="m20 20-4-4" fill-rule="evenodd"/></symbol></svg>');
    expect(result?.search).toHaveLength(2);
  });

  it.each([
    '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="bad" viewBox="0 0 24 24"><script>alert(1)</script></symbol></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="bad" viewBox="0 0 24 24"><path d="M0 0" onclick="x()"/></symbol></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="bad" viewBox="0 0 16 16"><path d="M0 0"/></symbol></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="bad" viewBox="0 0 24 24"><use href="#x"/></symbol></svg>',
  ])('rejects unsafe or incompatible SVG', (sprite) => {
    expect(parseNativeIconSprite(sprite)).toBeUndefined();
  });

  it('serializes bounded catalogue replacements through its storage owner', async () => {
    const set = vi.fn(async () => undefined);
    const executor = new NativeIconCatalogStorageMutationExecutor({ get: vi.fn(), set });
    const catalog = { complete: true, family: 'netsuite', fingerprint: 'a', geometry: {}, lastUsedAt: 1, version: 'v1' };
    await executor.replace([catalog]);
    expect(set).toHaveBeenCalledWith({ nspNativeIconCatalogV1: [catalog] });
  });
});
