export interface CommandCenterShortcutOptions {
  blocked: boolean;
  enabled: boolean;
  launch: () => Promise<unknown>;
  onError?: (error: unknown) => void;
}

export function isCommandCenterShortcut(
  event: Pick<
    KeyboardEvent,
    'ctrlKey' | 'key' | 'metaKey' | 'shiftKey'
  >,
): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    event.shiftKey &&
    event.key.toLowerCase() === 'k'
  );
}

export function handleCommandCenterShortcut(
  event: KeyboardEvent,
  options: CommandCenterShortcutOptions,
): boolean {
  if (
    options.blocked ||
    !options.enabled ||
    !isCommandCenterShortcut(event)
  ) {
    return false;
  }

  event.preventDefault();
  void options.launch().catch((error) => {
    options.onError?.(error);
  });
  return true;
}
