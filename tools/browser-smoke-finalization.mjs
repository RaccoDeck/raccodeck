const DEFAULT_TIMEOUT_MS = 5000;

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function outcomeRecord(outcome) {
  if (outcome.status === 'completed') return { status: 'completed' };
  if (outcome.status === 'timedout') return { status: 'timedout' };
  return { status: 'failed', message: errorMessage(outcome.error) };
}

async function settleBounded(operation, timeoutMs) {
  const settled = Promise.resolve()
    .then(operation)
    .then(
      (value) => ({ status: 'completed', value }),
      (error) => ({ status: 'failed', error }),
    );
  let timeout;
  try {
    return await Promise.race([
      settled,
      new Promise((resolve) => { timeout = setTimeout(() => resolve({ status: 'timedout' }), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timeout);
    // `settled` always handles a late rejection. Keep observing it after a timeout
    // so a supplied browser promise cannot turn into an unhandled rejection.
    void settled.then(() => undefined);
  }
}

function notStarted() {
  return { status: 'notstarted' };
}

/**
 * Finalizes only the harness passed by the smoke runner. It never retries browser
 * actions or touches processes outside that owned harness.
 */
export async function finalizeBrowserSmoke({ report, primaryFailure, failureOccurred = false, harness, writeReport, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  report.finalization = {
    diagnosticEvaluate: notStarted(),
    screenshot: notStarted(),
    reportWrite: notStarted(),
  };
  report.cleanup = notStarted();

  if (failureOccurred && typeof harness?.evaluate === 'function') {
    const diagnostic = await settleBounded(() => harness.evaluate(() => ({
      language: document.documentElement.lang,
      selectedLanguage: document.querySelector('#nsp-ui-language')?.value,
      languageStatus: document.querySelector('.nsp-language-control small')?.textContent,
    })), timeoutMs);
    report.finalization.diagnosticEvaluate = outcomeRecord(diagnostic);
    if (diagnostic.status === 'completed') report.surfaceFailure = diagnostic.value;
  }

  if (failureOccurred && typeof harness?.screenshot === 'function') {
    report.finalization.screenshot = outcomeRecord(await settleBounded(
      () => harness.screenshot('failed-surface.png'), timeoutMs,
    ));
  }

  let finalizationFailure;
  if (typeof harness?.close === 'function') {
    const cleanup = await settleBounded(() => harness.close(), timeoutMs);
    if (cleanup.status === 'completed') report.cleanup = { status: 'closed' };
    else if (cleanup.status === 'timedout') {
      report.cleanup = { status: 'timedout' };
      finalizationFailure = new Error(`Owned browser cleanup timed out after ${timeoutMs}ms.`);
    } else {
      report.cleanup = { status: 'failed', message: errorMessage(cleanup.error) };
      finalizationFailure = cleanup.error instanceof Error ? cleanup.error : new Error(errorMessage(cleanup.error));
    }
  }

  if (!failureOccurred && finalizationFailure) report.result = 'failed';
  report.finishedAt = new Date().toISOString();

  if (typeof writeReport === 'function') {
    // The serialized receipt truthfully says that this write was attempted; a
    // failed/timed-out write cannot update a receipt that was not persisted.
    report.finalization.reportWrite = { status: 'attempted' };
    const written = await settleBounded(writeReport, timeoutMs);
    report.finalization.reportWrite = outcomeRecord(written);
    if (written.status !== 'completed' && !finalizationFailure) {
      finalizationFailure = written.status === 'timedout'
        ? new Error(`Smoke receipt write timed out after ${timeoutMs}ms.`)
        : written.error instanceof Error ? written.error : new Error(errorMessage(written.error));
    }
  }

  return { primaryFailure, failureOccurred, finalizationFailure };
}

// This is the smoke runner's terminal composition, separated only so the real
// error-to-receipt path can be exercised without starting a browser process.
export async function completeBrowserSmokeRun({
  report, primaryFailure, failureOccurred = false, harness, writeReport, timeoutMs,
  logError = console.error, setExitCode = (code) => { process.exitCode = code; },
}) {
  if (failureOccurred) {
    report.result = 'failed';
    logError(errorMessage(primaryFailure));
    setExitCode(1);
  }
  const finalization = await finalizeBrowserSmoke({ report, primaryFailure, failureOccurred, harness, writeReport, timeoutMs });
  if (finalization.finalizationFailure) {
    logError(finalization.finalizationFailure.message);
    setExitCode(1);
  }
  return finalization;
}
