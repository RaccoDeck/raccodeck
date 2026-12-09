/**
 * SuiteQL troubleshooting hints for common NetSuite and Oracle SQL error patterns.
 *
 * Inspired by Timothy Dietrich's SuiteQL Query Tool diagnostic hints:
 * Translates cryptic NetSuite errors into actionable developer guidance.
 */

export function getSuiteQlErrorHint(errorMessage: string, query = ''): string | null {
  if (!errorMessage || typeof errorMessage !== 'string') return null;

  const msg = errorMessage.toLowerCase();
  const sql = (query || '').toLowerCase();

  // LIMIT keyword trap
  if (/\blimit\s+\d+/i.test(sql) || msg.includes('limit')) {
    return 'SuiteQL does not support the "LIMIT" keyword. Use "FETCH FIRST n ROWS ONLY" (Oracle 12c+) or "WHERE ROWNUM <= n" instead.';
  }

  // OFFSET keyword trap
  if (/\boffset\s+\d+/i.test(sql) || msg.includes('offset')) {
    return 'SuiteQL does not support standard OFFSET. For pagination, use ROWNUM filtering or "OFFSET n ROWS FETCH NEXT m ROWS ONLY" (supported on newer NetSuite versions).';
  }

  // UNEXPECTED_ERROR: unexposed column on the queried table
  if (msg.includes('unexpected_error') || msg.includes('unexpected error') || msg.includes('unexpected suitescript error')) {
    let hint = 'This usually means the query references a column that is not exposed to SuiteQL on that table, ' +
      'even though the field exists on the record. Try removing columns one at a time to isolate the culprit.';
    if (/\btransaction\b/.test(sql)) {
      hint += ' Note for the "transaction" table: "createdfrom" and "subsidiary" are not exposed at header level. ' +
        'Query them via the "transactionline" table instead (e.g. tl.createdfrom with tl.mainline = \'T\').';
    }
    return hint;
  }

  // Invalid or unsupported search: BUILTIN.DF() on non-list field or unsupported function
  if (msg.includes('invalid or unsupported search') || msg.includes('unsupported search') || msg.includes('invalid search')) {
    let hint = 'NetSuite raises this error for several known reasons:';
    hint += '\n1. Using BUILTIN.DF() on a column that is not a select/foreign-key reference.';
    hint += '\n2. Using unsupported functions (e.g. REGEXP_LIKE or non-standard SQL extensions).';
    hint += '\n3. Querying a non-searchable or private field.';
    return hint;
  }

  // Unknown identifier: typo, alias issue, or missing custom field prefix
  if (msg.includes('unknown identifier') || msg.includes('invalid identifier')) {
    return 'The column or alias does not exist on the table or is not exposed to SuiteQL. ' +
      'Check the field ID in the Records Catalog, and remember that custom fields must include their full script ID (e.g. custbody_..., custcol_...).';
  }

  // Table or view does not exist
  if (msg.includes('table or view does not exist') || msg.includes('invalid record type') || msg.includes('sss_invalid_record_type')) {
    return 'The table does not exist or is not accessible to your current role. ' +
      'Remember that SuiteQL table names use internal IDs (e.g. "Transaction", "Customer", "Item", "Employee").';
  }

  // SQL command not properly ended / syntax error
  if (
    msg.includes('sql command not properly ended') ||
    msg.includes('missing right parenthesis') ||
    msg.includes('missing expression') ||
    msg.includes('syntax error') ||
    msg.includes('parse error')
  ) {
    return 'SQL syntax error. Check for: trailing commas before FROM, unclosed parentheses, reserved SQL keywords used as column names without double quotes, or missing spaces.';
  }

  return null;
}
