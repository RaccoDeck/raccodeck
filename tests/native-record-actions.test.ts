// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { delegateVisibleNativeRecordAction, findVisibleNativeRecordAction } from '../src/modules/record-editor-power-mode/native-record-actions';

describe('visible native record actions', () => {
  it('delegates only an exact visible View control', () => {
    document.body.innerHTML = `
      <button id="history">View History</button>
      <button id="hidden" hidden>View Record</button>
      <button id="view">View Record</button>
    `;
    const control = findVisibleNativeRecordAction('view');
    const events: string[] = [];
    control?.addEventListener('nsp:native-record-action-intent', () => events.push('intent'));
    control?.addEventListener('click', () => events.push('click'));

    expect(control?.id).toBe('view');
    delegateVisibleNativeRecordAction('view', control!);
    expect(events).toEqual(['intent', 'click']);
  });
  it('delegates only an exact visible Print control', () => {
    document.body.innerHTML = `
      <button id="history">Print History</button>
      <button id="hidden" hidden>Print Record</button>
      <button id="print">Print</button>
    `;
    const control = findVisibleNativeRecordAction('print');
    const events: string[] = [];
    control?.addEventListener('nsp:native-record-action-intent', () => events.push('intent'));
    control?.addEventListener('click', () => events.push('click'));

    expect(control?.id).toBe('print');
    delegateVisibleNativeRecordAction('print', control!);
    expect(events).toEqual(['intent', 'click']);
  });
  it('uses only visible enabled exact-label controls and delegates intent before click', () => {
    document.body.innerHTML = `
      <button id="hidden" hidden>Delete</button>
      <button id="disabled" disabled>Delete</button>
      <button id="save-delete">Save & Delete</button>
      <button id="delete">Delete</button>
    `;
    const control = findVisibleNativeRecordAction('delete');
    const events: string[] = [];
    control?.addEventListener('nsp:native-record-action-intent', () => events.push('intent'));
    control?.addEventListener('click', () => events.push('click'));

    expect(control?.id).toBe('delete');
    delegateVisibleNativeRecordAction('delete', control!);
    expect(events).toEqual(['intent', 'click']);
  });
  it('finds exact visible actions exposed as accessible menu items', () => {
    document.body.innerHTML = `
      <div role="menu">
        <div id="history" role="menuitem">View History</div>
        <div id="hidden" role="menuitem" hidden>Edit Record</div>
        <div id="edit" role="menuitem" aria-label="Edit">Edit</div>
        <div id="compound" role="menuitem">Save & Delete</div>
        <div id="delete" role="menuitem">Delete Record</div>
      </div>
    `;
    const edit = findVisibleNativeRecordAction('edit');
    const remove = findVisibleNativeRecordAction('delete');
    const events: string[] = [];
    edit?.addEventListener('click', () => events.push('edit'));
    remove?.addEventListener('click', () => events.push('delete'));

    expect(edit?.id).toBe('edit');
    expect(remove?.id).toBe('delete');
    delegateVisibleNativeRecordAction('edit', edit!);
    delegateVisibleNativeRecordAction('delete', remove!);
    expect(events).toEqual(['edit', 'delete']);
  });
});
