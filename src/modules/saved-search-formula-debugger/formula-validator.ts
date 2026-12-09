/**
 * Saved Search Formula Validator & Formatter Engine
 * Analyzes NetSuite formula syntax: parentheses, quotes, field braces, CASE/END pairing, and Oracle SQL functions.
 */

export interface FormulaValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  fields: string[];
  functionsUsed: string[];
  formatted: string;
}

const COMMON_ORACLE_FUNCTIONS = [
  'NVL', 'NVL2', 'COALESCE', 'NULLIF', 'DECODE',
  'TO_CHAR', 'TO_DATE', 'TO_NUMBER',
  'SUBSTR', 'INSTR', 'LENGTH', 'REPLACE', 'TRIM', 'LTRIM', 'RTRIM', 'UPPER', 'LOWER', 'INITCAP',
  'ROUND', 'TRUNC', 'MOD', 'ABS', 'CEIL', 'FLOOR', 'POWER', 'SQRT', 'SIGN',
  'ADD_MONTHS', 'MONTHS_BETWEEN', 'SYSDATE'
];

/**
 * Validate formula syntax: balanced parentheses, quotes, braces, and CASE/END pairing.
 */
export function validateFormulaSyntax(rawFormula: string): FormulaValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fields: string[] = [];
  const functionsUsed: string[] = [];

  const text = (rawFormula ?? '').trim();
  if (!text) {
    return {
      isValid: true,
      errors: [],
      warnings: [],
      fields: [],
      functionsUsed: [],
      formatted: '',
    };
  }

  // 1. Check quote balance (ignoring escaped quotes '')
  let inQuote = false;
  let quoteCount = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "'") {
      if (inQuote && text[i + 1] === "'") {
        i++; // skip escaped quote
      } else {
        inQuote = !inQuote;
        quoteCount++;
      }
    }
  }
  if (inQuote) {
    errors.push('Unbalanced single quote: literal string is not closed.');
  }

  // 2. Check parentheses balance (outside quotes)
  let parenDepth = 0;
  let insideStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'") {
      if (insideStr && text[i + 1] === "'") i++;
      else insideStr = !insideStr;
      continue;
    }
    if (insideStr) continue;

    if (ch === '(') {
      parenDepth++;
    } else if (ch === ')') {
      parenDepth--;
      if (parenDepth < 0) {
        errors.push('Unexpected closing parenthesis ")" without matching opening "(".');
        break;
      }
    }
  }
  if (parenDepth > 0) {
    errors.push(`Missing ${parenDepth} closing parenthesis: formula contains unclosed "(".`);
  }

  // 3. Extract and check NetSuite {field} tokens
  const fieldRegex = /\{([^}]+)\}/g;
  let fieldMatch: RegExpExecArray | null;
  while ((fieldMatch = fieldRegex.exec(text)) !== null) {
    fields.push(fieldMatch[1].trim());
  }

  // Check for unclosed '{'
  let braceDepth = 0;
  insideStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'") {
      if (insideStr && text[i + 1] === "'") i++;
      else insideStr = !insideStr;
      continue;
    }
    if (insideStr) continue;

    if (ch === '{') braceDepth++;
    else if (ch === '}') braceDepth--;
  }
  if (braceDepth > 0) {
    errors.push('Unclosed field brace: formula contains "{" without matching "}".');
  }

  // 4. Check CASE / WHEN / THEN / ELSE / END structure
  const upper = text.toUpperCase();
  const caseMatches = upper.match(/\bCASE\b/g) || [];
  const endMatches = upper.match(/\bEND\b/g) || [];
  const whenMatches = upper.match(/\bWHEN\b/g) || [];
  const thenMatches = upper.match(/\bTHEN\b/g) || [];

  if (caseMatches.length !== endMatches.length) {
    errors.push(`Mismatched CASE/END: found ${caseMatches.length} CASE statement(s) but ${endMatches.length} END clause(s).`);
  }
  if (whenMatches.length !== thenMatches.length) {
    errors.push(`Mismatched WHEN/THEN: found ${whenMatches.length} WHEN condition(s) and ${thenMatches.length} THEN clause(s).`);
  }

  // 5. Detect functions used
  for (const fn of COMMON_ORACLE_FUNCTIONS) {
    const fnRegex = new RegExp(`\\b${fn}\\s*\\(`, 'i');
    if (fnRegex.test(text)) {
      functionsUsed.push(fn);
    }
  }

  // 6. Common warning checks
  if (upper.includes('|| NULL') || upper.includes('NULL ||')) {
    warnings.push('Concatenating with NULL will yield NULL in Oracle SQL. Use NVL() to provide a fallback.');
  }

  const formatted = formatFormula(text);

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    fields: Array.from(new Set(fields)),
    functionsUsed,
    formatted,
  };
}

/**
 * Format formula with clean indentation and uppercase keywords.
 */
export function formatFormula(raw: string): string {
  if (!raw || !raw.trim()) return '';

  let str = raw.trim();

  // Normalize spaces
  str = str.replace(/\s+/g, ' ');

  // Uppercase keywords
  const keywords = ['CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'AND', 'OR', 'NOT', 'IS NULL', 'IS NOT NULL', 'BETWEEN', 'LIKE', 'IN'];
  for (const kw of keywords) {
    const rx = new RegExp(`\\b${kw}\\b`, 'gi');
    str = str.replace(rx, kw);
  }

  // Format CASE WHEN into indented blocks
  if (str.toUpperCase().includes('CASE')) {
    str = str
      .replace(/\bCASE\b/g, '\nCASE\n ')
      .replace(/\bWHEN\b/g, '\n  WHEN ')
      .replace(/\bTHEN\b/g, ' THEN ')
      .replace(/\bELSE\b/g, '\n  ELSE ')
      .replace(/\bEND\b/g, '\nEND');

    const lines = str.split('\n').map((l) => l.trimRight()).filter((l) => l.trim() !== '');
    return lines.join('\n').trim();
  }

  return str;
}
