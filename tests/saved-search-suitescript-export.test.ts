import { describe, expect, it } from 'vitest';
import { generateMoveAccountScript, generateSuiteScript10, generateSuiteScript21, normalizeSavedSearchVariableName } from '../src/modules/saved-search-exporter/suitescript-export';
import type { SavedSearchDefinitionSnapshot } from '../src/core/page-bridge/page-bridge';

const snapshot: SavedSearchDefinitionSnapshot = {
  id: 'customsearch_orders',
  searchType: 'salesorder',
  filterExpression: [['mainline', 'is', 'T'], 'AND', ['formulatext: {memo}', 'isnotempty', '']],
  settings: [{ name: 'consolidationtype', value: 'NONE' }],
  columns: [{ name: 'trandate', label: 'Date', sort: 'DESC' }, { name: 'formulatext', formula: "{memo} || 'x'", join: 'customer', summary: 'GROUP', whenOrderedBy: 'trandate' }],
};

describe('Saved Search SuiteScript export', () => {
  it('normalizes a safe JavaScript variable name', () => {
    expect(normalizeSavedSearchVariableName(' 12 order-search ')).toBe('ordersearch');
    expect(normalizeSavedSearchVariableName('')).toBe('savedSearch');
  });
  it('generates SuiteScript 2.1 with filters, settings, columns and loop', () => {
    const result = generateSuiteScript21(snapshot, { includeLabels: true, includeResultLoop: true, variableName: 'orderSearch' });
    expect(result).toContain('@NApiVersion 2.1');
    expect(result).toContain('@NModuleScope SameAccount');
    expect(result).toContain('settings: [{"name":"consolidationtype","value":"NONE"}]');
    expect(result).toContain('search.createColumn({ name: "formulatext", join: "customer", formula: "{memo} || \'x\'", summary: search.Summary.GROUP })');
    expect(result).toContain('.setWhenOrderedBy({ name: "trandate" })');
    expect(result).toContain('const createOrderSearch = () =>');
    expect(result).toContain('const forEachOrderSearchResult = (callback) =>');
    expect(result).not.toContain('log.debug');
    expect(result).toContain('return { createOrderSearch, forEachOrderSearchResult };');
  });
  it('generates a SuiteScript 1.0 compatibility representation', () => {
    const result = generateSuiteScript10(snapshot, { includeLabels: true, includeResultLoop: true, variableName: 'search' });
    expect(result).toContain('nlapiCreateSearch("salesorder"');
    expect(result).toContain('not compliant with the SuiteScript 2.1 standard');
    expect(result).toContain('new nlobjSearchColumn("trandate", null, null).setLabel("Date").setSort(true)');
    expect(result).toContain('new nlobjSearchColumn("formulatext", "customer", "GROUP").setFormula("{memo} || \'x\'")');
    expect(result).toContain('var resultSet = search.runSearch();');
    expect(result).not.toContain('nlapiSearchRecord("salesorder"');
  });

  it('generates a Move Account SuiteScript snippet for cross-account deployment', () => {
    const result = generateMoveAccountScript(snapshot, {
      isPublic: true,
      scriptId: 'customsearch_my_migrated_search',
      title: 'Migrated Sales Orders',
    });
    expect(result).toContain('// Move Saved Search to Another NetSuite Account');
    expect(result).toContain("require(['N/search'], (search) => {");
    expect(result).toContain('type: "salesorder"');
    expect(result).toContain('title: "Migrated Sales Orders"');
    expect(result).toContain('id: "customsearch_my_migrated_search"');
    expect(result).toContain('isPublic: true');
    expect(result).toContain('const searchId = newSearch.save();');
    expect(result).toContain("window.open('/app/common/search/search.nl?cu=T&e=T&id=' + searchId, '_blank');");
  });
});
