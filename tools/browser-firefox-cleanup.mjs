/**
 * Closes only the Firefox driver created by this smoke harness. Returning to a
 * neutral document before session deletion prevents the extension surface from
 * remaining the active Firefox page during owned teardown.
 *
 * @param {{get(url: string): unknown, quit(): unknown}} driver
 * @returns {Promise<unknown>}
 */
export function closeOwnedFirefoxDriver(driver) {
  const finish = (navigationFailed, navigationError) => {
    let result;
    try {
      result = driver.quit();
    } catch (quitError) {
      return Promise.reject(navigationFailed
        ? new AggregateError([navigationError, quitError], 'Firefox neutral navigation and owned quit both failed')
        : quitError);
    }
    return Promise.resolve(result).then(
      (value) => {
        if (navigationFailed) throw navigationError;
        return value;
      },
      (quitError) => {
        if (navigationFailed) throw new AggregateError([navigationError, quitError], 'Firefox neutral navigation and owned quit both failed');
        throw quitError;
      },
    );
  };

  let navigation;
  try {
    navigation = driver.get('about:blank');
  } catch (navigationError) {
    return Promise.resolve().then(() => finish(true, navigationError));
  }
  return Promise.resolve(navigation).then(
    () => finish(false, undefined),
    (navigationError) => finish(true, navigationError),
  );
}
