// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import scriptEditorNewTabEntry, { NEW_TAB_CLASS, FILE_RECORD_CLASS } from '../src/modules/script-editor-new-tab/module.entry';

const NETSUITE_ORIGIN = 'https://td3050000.app.netsuite.com';

describe('script-editor-new-tab', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(async () => {
    await scriptEditorNewTabEntry.onDisable?.();
    document.body.innerHTML = '';
  });

  it('injects both "Open in new tab" and "Open File Record" on classic script view pages', async () => {
    document.body.innerHTML = `
      <div>
        <a id="edit-link" class="dottedlink" onclick="nlOpenWindow('/app/common/media/edittextmediaitem.nl?id=4567&parentid=89', 'editmediaitem', 800, 600, false); return false;">Edit</a>
      </div>
    `;

    await scriptEditorNewTabEntry.onPageLoad?.({
      url: `${NETSUITE_ORIGIN}/app/common/scripting/script.nl?id=123`,
    });

    const editLink = document.querySelector<HTMLAnchorElement>('#edit-link')!;
    const newTabLink = document.querySelector<HTMLAnchorElement>(`.${NEW_TAB_CLASS}`)!;
    const fileRecordLink = document.querySelector<HTMLAnchorElement>(`.${FILE_RECORD_CLASS}`)!;

    expect(newTabLink).not.toBeNull();
    expect(fileRecordLink).not.toBeNull();

    // Verify ordering
    expect(editLink.nextElementSibling).toBe(newTabLink);
    expect(newTabLink.nextElementSibling).toBe(fileRecordLink);

    // Verify New Tab link
    expect(newTabLink.href).toBe(`${NETSUITE_ORIGIN}/app/common/media/edittextmediaitem.nl?id=4567&parentid=89`);
    expect(newTabLink.textContent).toBe('Open in new tab');
    expect(newTabLink.target).toBe('_blank');
    expect(newTabLink.rel).toBe('noopener noreferrer');
    expect(newTabLink.classList.contains('dottedlink')).toBe(true);
    expect(newTabLink.style.marginLeft).toBe('8px');

    // Verify Open File Record link
    expect(fileRecordLink.href).toBe(`${NETSUITE_ORIGIN}/app/common/media/mediaitem.nl?uploadrectype=script&id=4567`);
    expect(fileRecordLink.textContent).toBe('Open File Record');
    expect(fileRecordLink.target).toBe('_blank');
    expect(fileRecordLink.rel).toBe('noopener noreferrer');
    expect(fileRecordLink.classList.contains('dottedlink')).toBe(true);
    expect(fileRecordLink.style.marginLeft).toBe('8px');
  });

  it('injects both links on redwood wrapped script view pages', async () => {
    document.body.innerHTML = `
      <div>
        <a id="edit-link" onclick="nlOpenWindow('/app/common/scripting/edittextmediaitem.nl?id=789')">Edit</a>
      </div>
    `;

    await scriptEditorNewTabEntry.onPageLoad?.({
      url: `${NETSUITE_ORIGIN}/next/app/common/scripting/script.nl?id=123`,
    });

    const newTabLink = document.querySelector<HTMLAnchorElement>(`.${NEW_TAB_CLASS}`);
    const fileRecordLink = document.querySelector<HTMLAnchorElement>(`.${FILE_RECORD_CLASS}`);

    expect(newTabLink?.href).toBe(`${NETSUITE_ORIGIN}/app/common/scripting/edittextmediaitem.nl?id=789`);
    expect(fileRecordLink?.href).toBe(`${NETSUITE_ORIGIN}/app/common/media/mediaitem.nl?uploadrectype=script&id=789`);
    expect(fileRecordLink?.textContent).toBe('Open File Record');
  });

  it('omits "Open File Record" on script EDIT mode (?e=T)', async () => {
    document.body.innerHTML = `
      <div>
        <a id="edit-link" onclick="nlOpenWindow('/app/common/media/edittextmediaitem.nl?id=4567')">Edit</a>
      </div>
    `;

    await scriptEditorNewTabEntry.onPageLoad?.({
      url: `${NETSUITE_ORIGIN}/app/common/scripting/script.nl?id=123&e=T`,
    });

    expect(document.querySelector(`.${NEW_TAB_CLASS}`)).not.toBeNull();
    expect(document.querySelector(`.${FILE_RECORD_CLASS}`)).toBeNull();
  });

  it('omits "Open File Record" when DOM has edit mode input', async () => {
    document.body.innerHTML = `
      <form>
        <input type="hidden" name="e" value="T" />
        <a id="edit-link" onclick="nlOpenWindow('/app/common/media/edittextmediaitem.nl?id=4567')">Edit</a>
      </form>
    `;

    await scriptEditorNewTabEntry.onPageLoad?.({
      url: `${NETSUITE_ORIGIN}/app/common/scripting/script.nl?id=123`,
    });

    expect(document.querySelector(`.${NEW_TAB_CLASS}`)).not.toBeNull();
    expect(document.querySelector(`.${FILE_RECORD_CLASS}`)).toBeNull();
  });

  it('omits "Open File Record" on file cabinet folders route', async () => {
    document.body.innerHTML = `
      <div>
        <a id="edit-link" onclick="nlOpenWindow('/app/common/media/edittextmediaitem.nl?id=4567')">Edit</a>
      </div>
    `;

    await scriptEditorNewTabEntry.onPageLoad?.({
      url: `${NETSUITE_ORIGIN}/app/common/media/mediaitemfolders.nl?folder=42`,
    });

    expect(document.querySelector(`.${NEW_TAB_CLASS}`)).not.toBeNull();
    expect(document.querySelector(`.${FILE_RECORD_CLASS}`)).toBeNull();
  });

  it('remains singleton and updates cleanly across multiple lifecycle / mutation calls', async () => {
    document.body.innerHTML = `
      <div>
        <a id="edit-link" onclick="nlOpenWindow('/app/common/media/edittextmediaitem.nl?id=4567')">Edit</a>
      </div>
    `;

    await scriptEditorNewTabEntry.onPageLoad?.({
      url: `${NETSUITE_ORIGIN}/app/common/scripting/script.nl?id=123`,
    });
    await scriptEditorNewTabEntry.onPageLoad?.({
      url: `${NETSUITE_ORIGIN}/app/common/scripting/script.nl?id=123`,
    });

    expect(document.querySelectorAll(`.${NEW_TAB_CLASS}`)).toHaveLength(1);
    expect(document.querySelectorAll(`.${FILE_RECORD_CLASS}`)).toHaveLength(1);

    await scriptEditorNewTabEntry.onDisable?.();
    expect(document.querySelectorAll(`.${NEW_TAB_CLASS}`)).toHaveLength(0);
    expect(document.querySelectorAll(`.${FILE_RECORD_CLASS}`)).toHaveLength(0);
  });
});
