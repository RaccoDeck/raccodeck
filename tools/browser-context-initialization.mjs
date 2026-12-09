// A failed initializer must close its context before the caller has a harness.
export async function initializeOwnedBrowserContext(context, initialize, afterClose) {
  const close = async () => {
    // Temporary data stays available if the browser cannot be confirmed closed.
    await context.close();
    await afterClose?.();
  };
  try {
    return await initialize(context, close);
  } catch (initializationError) {
    try {
      await close();
    } catch (cleanupError) {
      throw new AggregateError([initializationError, cleanupError], 'Browser initialization and cleanup failed', { cause: initializationError });
    }
    throw initializationError;
  }
}
