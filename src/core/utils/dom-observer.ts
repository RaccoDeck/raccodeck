export function observeDom(callback: () => void, options = { throttle: 300 }) {
  let timeout: NodeJS.Timeout | null = null;
  const observer = new MutationObserver((records) => {
    const hasRelevant = records.some((r) => {
      const el = r.target instanceof Element ? r.target : r.target.parentElement;
      return !el?.closest('.cm-editor, .cm-scroller, .cm-content, .CodeMirror, [data-widget="Code"]');
    });
    if (!hasRelevant) return;
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(callback, options.throttle);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    if (timeout) clearTimeout(timeout);
  };
}
