// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { renderFileCabinetNavigatorPanel } from '../src/modules/file-cabinet-navigator/module.entry';
import { fileCabinetNavigatorManifest } from '../src/modules/file-cabinet-navigator/module.manifest';

describe('file-cabinet-navigator UI adapter', () => {
  it('reads active content and renders exclusively in its panel owner document', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="content"></iframe><iframe id="panel"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    contentDocument.title = 'Embedded SuiteScripts Folder';
    contentDocument.body.innerHTML = `
      <h1>SuiteScripts</h1>
      <a href="https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=7203">utility.js</a>
      <a href="https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=123">Utility Script</a>`;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    renderFileCabinetNavigatorPanel(container, {
      url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=1',
      uiAdapter: { contentDocument } as never,
    });

    expect(container.textContent).toContain('utility.js');
    expect(container.textContent).toContain('Utility Script');
    expect(panelDocument.querySelector('table')).toBeTruthy();
    expect(document.querySelector('table')).toBeNull();
  });

  it('declares explicit Classic, Redwood, and pending Next support', () => {
    expect(fileCabinetNavigatorManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(fileCabinetNavigatorManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });
});
