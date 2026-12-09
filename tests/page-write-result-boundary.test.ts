import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  buildCanonicalBulkExecutionManifest,
  validatePageWriteOperationResult,
} from '../src/core/messaging/page-write-operations';

const PAGE_URL = 'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=7';

describe('operation-discriminated page-write results', () => {
  it('accepts real-shaped record and Field Help results and rejects target drift', () => {
    const bodyOperation = {
      afterValue: 'after',
      beforeValue: 'before',
      fieldId: 'memo',
      kind: 'bodyField' as const,
      recordId: '7',
      recordType: 'customrecord_example',
      url: PAGE_URL,
    };
    const bodyResult = {
      afterValue: 'after',
      beforeValue: 'before',
      capabilityPath: '2.x',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '7',
      recordType: 'customrecord_example',
    };
    expect(validatePageWriteOperationResult(bodyOperation, bodyResult)).toBe(true);
    expect(validatePageWriteOperationResult(bodyOperation, {})).toBe(false);
    expect(validatePageWriteOperationResult(bodyOperation, {
      ...bodyResult,
      kind: 'recordDelete',
    })).toBe(false);
    expect(validatePageWriteOperationResult(bodyOperation, {
      ...bodyResult,
      recordId: '8',
    })).toBe(false);
    expect(validatePageWriteOperationResult(bodyOperation, {
      ...bodyResult,
      afterValue: 'forged',
    })).toBe(false);
    expect(validatePageWriteOperationResult(bodyOperation, {
      ...bodyResult,
      extra: true,
    })).toBe(false);

    const sublistOperation = {
      afterValue: '2',
      beforeValue: '1',
      fieldId: 'quantity',
      kind: 'sublistField' as const,
      line: 0,
      recordId: '7',
      recordType: 'salesorder',
      sublistId: 'item',
      url: PAGE_URL,
    };
    expect(validatePageWriteOperationResult(sublistOperation, {
      afterValue: '2',
      beforeValue: '1',
      capabilityPath: '1.0',
      fieldId: 'quantity',
      kind: 'sublistField',
      line: 0,
      recordId: '7',
      recordType: 'salesorder',
      submittedId: '7',
      sublistId: 'item',
    })).toBe(true);

    const deleteOperation = {
      kind: 'recordDelete' as const,
      recordId: '7',
      recordType: 'customrecord_example',
      url: PAGE_URL,
    };
    expect(validatePageWriteOperationResult(deleteOperation, {
      afterValue: '',
      beforeValue: '',
      capabilityPath: '2.x',
      fieldId: '',
      kind: 'recordDelete',
      recordId: '7',
      recordType: 'customrecord_example',
    })).toBe(true);

    const valueOperation = {
      beforeValue: 'old',
      fieldId: 'custrecord_status',
      kind: 'fieldHelpSetValue' as const,
      text: 'New status',
      url: PAGE_URL,
      value: 'new',
      valueHash: '0123456789abcdef',
    };
    expect(validatePageWriteOperationResult(valueOperation, {
      afterValue: 'new',
      beforeValue: 'old',
      capabilityPath: 'currentRecord',
      fieldId: 'custrecord_status',
      kind: 'fieldHelpSetValue',
      text: 'New status',
      value: 'new',
    })).toBe(true);

    const mandatoryOperation = {
      beforeRequired: false,
      fieldId: 'memo',
      kind: 'fieldHelpSetMandatory' as const,
      required: true,
      url: PAGE_URL,
    };
    expect(validatePageWriteOperationResult(mandatoryOperation, {
      beforeRequired: false,
      capabilityPath: 'nlapi',
      fieldId: 'memo',
      kind: 'fieldHelpSetMandatory',
      required: true,
    })).toBe(true);

    const disabledOperation = {
      beforeDisabled: true,
      disabled: false,
      fieldId: 'memo',
      kind: 'fieldHelpSetDisabled' as const,
      url: PAGE_URL,
    };
    expect(validatePageWriteOperationResult(disabledOperation, {
      beforeDisabled: true,
      capabilityPath: 'nlapi',
      disabled: false,
      fieldId: 'memo',
      kind: 'fieldHelpSetDisabled',
    })).toBe(true);
  });

  it('binds File results to positive IDs, targets, outcomes, and partial cleanup', () => {
    const createOperation = {
      contents: 'define([], () => ({}));',
      contentHash: '0123456789abcdef',
      fileName: 'script.js',
      fileType: 'JAVASCRIPT' as const,
      folderId: '10',
      kind: 'fileCreate' as const,
      url: PAGE_URL,
    };
    const createResult = {
      capabilityPath: '2.x',
      fileId: '51',
      fileName: 'script.js',
      folderId: '10',
      kind: 'fileCreate',
    };
    expect(validatePageWriteOperationResult(createOperation, createResult)).toBe(true);
    expect(validatePageWriteOperationResult(createOperation, {
      ...createResult,
      fileName: 'other.js',
    })).toBe(false);
    expect(validatePageWriteOperationResult(createOperation, {
      ...createResult,
      fileId: '0',
    })).toBe(false);

    const updateOperation = {
      contents: 'define([], () => ({ updated: true }));',
      contentHash: 'fedcba9876543210',
      fileId: '51',
      fileName: 'script.js',
      fileType: 'JAVASCRIPT' as const,
      folderId: '10',
      kind: 'fileUpdate' as const,
      url: PAGE_URL,
    };
    const successResult = {
      capabilityPath: '2.x',
      fileId: '52',
      fileName: 'script.js',
      folderId: '10',
      kind: 'fileUpdate',
      outcome: 'success',
      replacedFileId: '51',
    };
    expect(validatePageWriteOperationResult(updateOperation, successResult)).toBe(true);
    const partialResult = {
      ...successResult,
      cleanup: {
        createdFileId: '52',
        guidance: 'Review both files and delete one explicitly.',
        originalFileId: '51',
        step: 'delete-original',
      },
      outcome: 'partial',
    };
    expect(validatePageWriteOperationResult(updateOperation, partialResult)).toBe(true);
    const originalDeleteUnknown = {
      ...successResult,
      cleanup: {
        createdFileId: '52',
        guidance: 'Verify whether the original still exists before any further write.',
        originalFileId: '51',
        step: 'verify-original-file',
      },
      outcome: 'unknown',
    };
    expect(validatePageWriteOperationResult(updateOperation, originalDeleteUnknown)).toBe(true);
    expect(validatePageWriteOperationResult(updateOperation, {
      ...originalDeleteUnknown,
      cleanup: { ...originalDeleteUnknown.cleanup, createdFileId: '53' },
    })).toBe(false);
    expect(validatePageWriteOperationResult(updateOperation, {
      ...partialResult,
      cleanup: { ...partialResult.cleanup, originalFileId: '50' },
    })).toBe(false);
    expect(validatePageWriteOperationResult(updateOperation, {
      ...successResult,
      folderId: '11',
    })).toBe(false);

    const deleteOperation = {
      fileId: '52',
      kind: 'fileDelete' as const,
      url: PAGE_URL,
    };
    expect(validatePageWriteOperationResult(deleteOperation, {
      capabilityPath: '2.x',
      fileId: '52',
      fileName: 'script.js',
      folderId: '10',
      kind: 'fileDelete',
    })).toBe(true);
    expect(validatePageWriteOperationResult(deleteOperation, {
      capabilityPath: '2.x',
      fileId: '53',
      fileName: 'script.js',
      folderId: '10',
      kind: 'fileDelete',
    })).toBe(false);
  });

  it('requires exact SuiteRunner metadata and bounded execution-specific output', () => {
    const scriptOperation = {
      codeHash: '0123456789abcdef',
      executionType: 'suitescript2' as const,
      kind: 'suiteRunner' as const,
      source: 'return { answer: 42 };',
      url: PAGE_URL,
    };
    const scriptResult = {
      codeHash: '0123456789abcdef',
      detectedApis: [],
      elapsedMs: 12,
      executionType: 'suitescript2',
      kind: 'suiteRunner',
      mutationDetected: false,
      resultPreview: '{\n  "answer": 42\n}',
      value: { answer: 42 },
    };
    expect(validatePageWriteOperationResult(scriptOperation, scriptResult)).toBe(true);
    expect(validatePageWriteOperationResult(scriptOperation, {
      ...scriptResult,
      codeHash: 'fedcba9876543210',
    })).toBe(false);
    expect(validatePageWriteOperationResult(scriptOperation, {
      ...scriptResult,
      executionType: 'suitescript1',
    })).toBe(false);
    expect(validatePageWriteOperationResult(scriptOperation, {
      ...scriptResult,
      value: 'x'.repeat(10_001),
    })).toBe(false);
    expect(validatePageWriteOperationResult(scriptOperation, {
      ...scriptResult,
      extra: true,
    })).toBe(false);

    const suiteQlOperation = {
      codeHash: 'fedcba9876543210',
      executionType: 'suiteql' as const,
      kind: 'suiteRunner' as const,
      source: 'SELECT id FROM customer',
      url: PAGE_URL,
    };
    const suiteQlResult = {
      codeHash: 'fedcba9876543210',
      columns: ['id'],
      detectedApis: ['N/query'],
      elapsedMs: 15,
      executionType: 'suiteql',
      kind: 'suiteRunner',
      mutationDetected: false,
      resultPreview: '[{"id":"1"}]',
      rows: [{ id: '1' }],
    };
    expect(validatePageWriteOperationResult(suiteQlOperation, suiteQlResult)).toBe(true);
    expect(validatePageWriteOperationResult(suiteQlOperation, {
      ...suiteQlResult,
      rows: [{ unexpected: '1' }],
    })).toBe(false);
    expect(validatePageWriteOperationResult(suiteQlOperation, {
      ...suiteQlResult,
      resultPreview: 'x'.repeat(4_004),
    })).toBe(false);
  });

  it('binds Bulk rows in order and verifies maps, markers, backup, and counts', () => {
    const submitOperationDraft = {
      dryRun: false,
      kind: 'bulkRecordSubmitFields' as const,
      recordType: 'customrecord_nsp_uat',
      rows: [
        {
          afterValues: { memo: 'after-7' },
          beforeValues: { memo: 'before-7' },
          recordId: '7',
        },
        {
          afterValues: { memo: 'after-8' },
          beforeValues: { memo: 'before-8' },
          recordId: '8',
        },
      ],
      stopOnError: false,
      url: PAGE_URL,
    };
    const backupExport = buildCanonicalBulkExecutionManifest(submitOperationDraft);
    const backupHash = createHash('sha256').update(backupExport).digest('hex').slice(0, 16);
    const submitOperation = { ...submitOperationDraft, backupExport, backupHash };
    const submitResult = {
      backupHash,
      dryRun: false,
      errorCount: 0,
      kind: 'bulkRecordSubmitFields',
      recordType: 'customrecord_nsp_uat',
      rowCount: 2,
      rows: [
        {
          afterValues: { memo: 'after-7' },
          beforeValues: { memo: 'before-7' },
          capabilityPath: '2.x',
          recordId: '7',
          status: 'success',
        },
        {
          afterValues: { memo: 'after-8' },
          beforeValues: { memo: 'before-8' },
          capabilityPath: '2.x',
          recordId: '8',
          status: 'success',
        },
      ],
      stoppedOnError: false,
      successCount: 2,
      unknownCount: 0,
    };
    expect(validatePageWriteOperationResult(submitOperation, submitResult)).toBe(true);
    expect(validatePageWriteOperationResult(submitOperation, {
      ...submitResult,
      rows: [...submitResult.rows].reverse(),
    })).toBe(false);
    expect(validatePageWriteOperationResult(submitOperation, {
      ...submitResult,
      rows: [
        { ...submitResult.rows[0], afterValues: { memo: 'forged' } },
        submitResult.rows[1],
      ],
    })).toBe(false);
    expect(validatePageWriteOperationResult(submitOperation, {
      ...submitResult,
      backupHash: 'fedcba9876543210',
    })).toBe(false);
    expect(validatePageWriteOperationResult(submitOperation, {
      ...submitResult,
      successCount: 1,
    })).toBe(false);

    const unknownSubmitResult = {
      ...submitResult,
      rows: [{ ...submitResult.rows[0], status: 'unknown' }],
      successCount: 0,
      unknownCount: 1,
    };
    expect(validatePageWriteOperationResult(submitOperation, unknownSubmitResult)).toBe(true);
    expect(validatePageWriteOperationResult(submitOperation, {
      ...unknownSubmitResult,
      unknownCount: 0,
    })).toBe(false);
    expect(validatePageWriteOperationResult(submitOperation, {
      ...submitResult,
      rows: [
        { ...submitResult.rows[0], status: 'unknown' },
        submitResult.rows[1],
      ],
      successCount: 1,
      unknownCount: 1,
    })).toBe(false);

    const deleteOperation = {
      dryRun: true,
      kind: 'bulkRecordDelete' as const,
      recordType: 'customrecord_nsp_uat',
      rows: [
        { markerFieldId: 'memo', markerValue: 'NSP-UAT-7', recordId: '7' },
        { markerFieldId: 'memo', markerValue: 'NSP-UAT-8', recordId: '8' },
      ],
      stopOnError: true,
      url: PAGE_URL,
    };
    const stoppedResult = {
      dryRun: true,
      errorCount: 1,
      kind: 'bulkRecordDelete',
      recordType: 'customrecord_nsp_uat',
      rowCount: 2,
      rows: [{
        capabilityPath: '1.0',
        error: 'Marker changed.',
        markerFieldId: 'memo',
        markerValue: 'NSP-UAT-7',
        recordId: '7',
        status: 'error',
      }],
      stoppedOnError: true,
      successCount: 0,
      unknownCount: 0,
    };
    expect(validatePageWriteOperationResult(deleteOperation, stoppedResult)).toBe(true);
    expect(validatePageWriteOperationResult(deleteOperation, {
      ...stoppedResult,
      rows: [{
        ...stoppedResult.rows[0],
        markerValue: 'NSP-UAT-8',
      }],
    })).toBe(false);
    expect(validatePageWriteOperationResult(deleteOperation, {
      ...stoppedResult,
      stoppedOnError: false,
    })).toBe(false);
    expect(validatePageWriteOperationResult(deleteOperation, {
      ...stoppedResult,
      errorCount: 0,
      rows: [{ ...stoppedResult.rows[0], error: undefined, status: 'unknown' }],
      stoppedOnError: false,
      unknownCount: 1,
    })).toBe(false);
  });

  it('accepts only internally consistent capability probe reports', () => {
    const operation = {
      includeModuleLoad: false,
      kind: 'capabilityProbe' as const,
      url: PAGE_URL,
    };
    const report = {
      domNative: {
        deleteControl: false,
        editForm: false,
        fileCabinetPage: false,
        fileInput: false,
        saveControl: false,
        textEditor: false,
      },
      recommendedFilePath: 'none',
      recommendedRecordPath: 'none',
      suiteScript1: {
        deleteRecord: false,
        getRecordId: false,
        getRecordType: false,
        loadRecord: false,
        lookupField: false,
        submitField: false,
        submitRecord: false,
      },
      suiteScript2: {
        errors: {},
        hasRequire: false,
        modules: {},
      },
    };
    expect(validatePageWriteOperationResult(operation, report)).toBe(true);
    expect(validatePageWriteOperationResult(operation, {
      ...report,
      recommendedRecordPath: '2.x',
    })).toBe(false);
    expect(validatePageWriteOperationResult(operation, {
      ...report,
      suiteScript2: {
        errors: {},
        hasRequire: false,
        modules: { record: true },
      },
    })).toBe(false);
    expect(validatePageWriteOperationResult(operation, {
      ...report,
      unexpected: true,
    })).toBe(false);
  });
});
