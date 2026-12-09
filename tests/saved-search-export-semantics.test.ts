import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { SavedSearchDefinitionSnapshot } from '../src/core/page-bridge/page-bridge';
import { generateSuiteScript10, generateSuiteScript21 } from '../src/modules/saved-search-exporter/suitescript-export';

const options = { includeLabels: true, includeResultLoop: false, variableName: 'savedSearch' };
const definition: SavedSearchDefinitionSnapshot = {
  id: 'customsearch_export_fixture', searchType: 'inventoryitem', settings: [],
  filterExpression: [['type', 'anyof', 'InvtPart']],
  columns: [{ name: 'itemid', function: 'none', sort: 'NONE', label: 'Name' }],
};

// This dependency records generator arguments only. It is not a NetSuite API
// emulator, page provider or evidence of backend search execution.
function factoryArguments(snapshot: SavedSearchDefinitionSnapshot): Record<string, any> {
  let factory: (() => unknown) | undefined;
  let captured: Record<string, any> | undefined;
  const forbid = () => { throw new Error('Generated factory must not run or save a search'); };
  const search = {
    Type: Object.freeze({ INVENTORY_ITEM: 'inventoryitem', SALES_ORDER: 'salesorder' }),
    Sort: Object.freeze({ ASC: 'ASC', DESC: 'DESC', NONE: 'NONE' }),
    Summary: Object.freeze({ GROUP: 'GROUP' }),
    createColumn: (column: Record<string, unknown>) => column,
    create: (value: Record<string, any>) => { captured = value; return { run: forbid, save: forbid }; },
  };
  runInNewContext(generateSuiteScript21(snapshot, options), {
    define: (_dependencies: string[], build: (dependency: typeof search) => { createSavedSearch: () => unknown }) => {
      factory = build(search).createSavedSearch;
    },
  }, { timeout: 1000 });
  expect(factory).toBeTypeOf('function');
  factory!();
  return captured!;
}

function legacySortCalls(sort: string): boolean[] {
  const calls: boolean[] = [];
  class ColumnRecorder {
    setLabel() { return this; }
    setSort(value: boolean) { calls.push(value); return this; }
  }
  const snapshot = { ...definition, columns: [{ name: 'itemid', sort }] };
  runInNewContext(generateSuiteScript10(snapshot, options), {
    nlobjSearchColumn: ColumnRecorder,
    nlapiCreateSearch: () => ({}),
  }, { timeout: 1000 });
  return calls;
}

describe('generated Saved Search arguments', () => {
  it.each(['inventoryitem', 'salesorder', 'customrecord_uat_export'])('preserves captured raw type %s without guessing enum keys', searchType => {
    expect(factoryArguments({ ...definition, searchType }).type).toBe(searchType);
  });

  it.each(['none', 'NONE', ' None '])('omits the native no-function sentinel %s without removing valid Sort.NONE', value => {
    const result = factoryArguments({ ...definition, columns: [{ name: 'itemid', function: value, sort: 'NONE', label: 'Name' }] });
    expect(result.columns[0]).not.toHaveProperty('function');
    expect(result.columns[0]).toMatchObject({ name: 'itemid', sort: 'NONE', label: 'Name' });
  });

  it('retains a real function, formula, descending order and the full filter expression', () => {
    const result = factoryArguments({ ...definition, columns: [{ name: 'formulanumeric', formula: 'NVL({quantity},0)', function: 'round', sort: 'DESC', label: 'Rounded' }] });
    expect(result.type).toBe('inventoryitem');
    expect(result.filterExpression).toBeUndefined();
    expect(result.filters).toEqual([['type', 'anyof', 'InvtPart']]);
    expect(result.columns).toEqual([{ name: 'formulanumeric', formula: 'NVL({quantity},0)', function: 'round', sort: 'DESC', label: 'Rounded' }]);
  });

  it('does not turn legacy no-sort into an ascending sort call', () => {
    expect(legacySortCalls('NONE')).toEqual([]);
  });

  it.each([['ASC', false], ['DESC', true]] as const)('retains the legacy %s sort meaning', (sort, expected) => {
    expect(legacySortCalls(sort)).toEqual([expected]);
  });
});
