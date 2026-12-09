export interface PrivateUatTarget { readonly account: string; readonly origin: string; }
export function validatePrivateUatTarget(value: unknown): PrivateUatTarget;
export function readPrivateUatTarget(root: string): PrivateUatTarget;
