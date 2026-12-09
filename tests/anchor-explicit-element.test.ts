// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NetSuiteAnchorRegistry } from '../src/platform/netsuite/anchor-registry';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';

const URL = 'https://1234567.app.netsuite.com/app/common/entity/custjob.nl?id=42';
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; delete (window as any).NS; });

function registry(element: Element, accept = () => true) {
  return new NetSuiteAnchorRegistry([{ id: 'field.label', target: 'host', pageTypes: ['record'],
    description: 'Known native label', reviewOwner: 'unassigned',
    variants: [{ id: 'known-label', element, selectors: ['label'], accept }],
  }]);
}

describe('explicit native anchor candidate', () => {
  it('uses its known label without scanning the document', () => {
    document.body.innerHTML = '<label id="known">Known</label><label>Another label</label>';
    const element = document.getElementById('known')!;
    const context = resolveNetSuitePageContext(document, { hostUrl: URL });
    const scan = vi.spyOn(document, 'querySelectorAll');
    expect(registry(element).resolve('field.label', context)).toMatchObject({ status: 'available', element, document });
    expect(scan).not.toHaveBeenCalled();
  });

  it.each(['disconnected', 'foreign', 'rejected'] as const)('does not fall back to another label for a %s candidate', (kind) => {
    document.body.innerHTML = '<label>Native fallback must not be selected</label>';
    let element = document.createElement('label');
    if (kind === 'foreign') {
      const frame = document.createElement('iframe'); document.body.append(frame);
      element = frame.contentDocument!.createElement('label'); frame.contentDocument!.body.append(element);
    } else if (kind === 'rejected') document.body.append(element);
    const context = resolveNetSuitePageContext(document, { hostUrl: URL });
    const scan = vi.spyOn(document, 'querySelectorAll');
    expect(registry(element, () => kind !== 'rejected').resolve('field.label', context).status).toBe('pending');
    expect(scan).not.toHaveBeenCalled();
  });

  it('retains the native form initialization gate', () => {
    document.body.innerHTML = '<label>Known</label>';
    (window as any).NS = { form: { isInited: () => false } };
    const element = document.querySelector('label')!;
    expect(registry(element).resolve('field.label', resolveNetSuitePageContext(document, { hostUrl: URL })).status).toBe('pending');
  });

  it('retains route restrictions', () => {
    document.body.innerHTML = '<label>Known</label>';
    expect(registry(document.querySelector('label')!).resolve('field.label',
      resolveNetSuitePageContext(document, { hostUrl: 'https://1234567.app.netsuite.com/app/center/card.nl' })).status).toBe('unsupported');
  });
});
