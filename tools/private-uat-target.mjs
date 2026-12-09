import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Local operator configuration, never inferred from an untrusted evidence packet. */
export function validatePrivateUatTarget(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || value.schemaVersion !== 1 || value.approved !== true
    || typeof value.account !== 'string' || !/^[A-Z0-9_]+$/.test(value.account)
    || typeof value.origin !== 'string') {
    throw new Error('An explicitly approved private UAT target is required.');
  }
  const expected = `https://${value.account.toLowerCase().replaceAll('_', '-')}.app.netsuite.com`;
  if (value.origin !== expected) {
    throw new Error('Private UAT origin must exactly match its approved account.');
  }
  return Object.freeze({ account: value.account, origin: value.origin });
}

export function readPrivateUatTarget(root) {
  let value;
  try {
    value = JSON.parse(readFileSync(resolve(root, '.local/uat-target.json'), 'utf8').replace(/^\uFEFF/u, ''));
  } catch {
    throw new Error('Missing or malformed .local/uat-target.json; UAT target validation is blocked.');
  }
  return validatePrivateUatTarget(value);
}
