function stripSuiteQlCommentsAndLiterals(query: string): string {
  return query
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:\"\"|[^"])*"/g, '""');
}

export function isReadOnlySuiteQl(query: string): boolean {
  const normalized = query.trim().replace(/;+\s*$/g, '').toLowerCase();
  if (!normalized) return false;
  const sanitized = stripSuiteQlCommentsAndLiterals(normalized);
  if (sanitized.includes(';')) return false;

  const blockedKeywords = /\b(insert|update|delete|merge|upsert|drop|alter|create|truncate|grant|revoke|execute|begin|commit|rollback)\b/i;
  if (blockedKeywords.test(sanitized)) return false;

  return sanitized.startsWith('select ') || sanitized.startsWith('with ');
}