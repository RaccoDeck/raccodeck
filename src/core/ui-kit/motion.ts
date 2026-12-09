export function prefersReducedMotion(view: Window = window): boolean {
  try {
    return Boolean(view.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}
