export function findVisibleDashboardRefreshButtons(
  root: ParentNode = document,
): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>('[data-action="refresh"]'),
  ).filter((button) => {
    const inlineStyle = button.getAttribute('style') ?? '';
    return !button.hidden &&
      button.style.display !== 'none' &&
      !inlineStyle.includes('display: none');
  });
}

export function refreshVisibleDashboardPortlets(
  root: ParentNode = document,
): number {
  const buttons = findVisibleDashboardRefreshButtons(root);
  for (const button of buttons) button.click();
  return buttons.length;
}
