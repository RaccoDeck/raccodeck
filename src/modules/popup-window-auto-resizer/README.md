# Popup Window Auto Resizer

`popup-window-auto-resizer` is an experimental Navigation feature declared as **read**, but it attempts to move and resize browser windows. It is the existing **default-on** exception in this documentation lot. The manifest declares top-frame content runtime, Classic/Redwood/Next and Chromium/Firefox support, with Safari set to false; it exposes no setting or extension UI. The declared read risk and support fields do not establish that a browser will permit window resizing.

## Eligibility and requested size

On enable and on every page-load lifecycle call, the entry takes `uiAdapter.hostDocument.defaultView` (or the global `window`) and runs only if `isNetSuitePopupWindow` accepts it. That client-side predicate requires:

- it is the top window;
- `toolbar`, `locationbar`, and `menubar` are not explicitly `visible: true`;
- the supplied `context.url` (or window URL) contains one of five path fragments—`inventorynumberrecord.nl`, `inventorydetail.nl`, `binlookup.nl`, `addressbook.nl`, or `quickview.nl`—or one of `nlpopup=T`, `pop=T`, `frame=be`, or `quicksearch=`;
- the current outer width **and** height are not each at least 95% of the reported available screen.

It lower-cases paths and query text, but does not validate the URL hostname, protocol, account, opener, route permission, or that browser chrome properties accurately classify the window. Missing chrome properties pass the visible-toolbar checks. A URL can be parsed with `https://netsuite.local` as a fallback base, so the predicate is an eligibility heuristic rather than a NetSuite-origin authorization boundary.

The request sends screen work-area values: `availLeft`, `availTop`, `availWidth`, `availHeight`, plus full screen width and height. Missing offsets fall back to zero; falsy available dimensions fall back to 1600 by 1000, and falsy full-screen dimensions use the available values. There is no content measurement, finite-value or maximum bound, per-monitor validation, or size preference. If a response has a truthy `ok` value, the helper dispatches a synthetic `resize` event and returns success; it does not measure the final geometry. The lifecycle caller ignores that return value.

## Dispatch, receiver and fallback

The content entry sends `NSP_RESIZE_POPUP_WINDOW` with `browser.runtime.sendMessage`. [The background listener](../../../entrypoints/background.ts) recognizes that action, requires a numeric `sender.tab.windowId` and checks API presence before looking up that window with `browser.windows.get(..., { populate: true })`. It then uses the exported `shouldResizePopupWindow` helper to reject a missing window, any non-`popup` type, more than one reported tab, or maximized/fullscreen state. An empty or missing tab list passes. This receiver branch does not separately check sender ID, frame, URL, NetSuite hostname, route, account, current feature state or request nonce, and does not revalidate the target before updating it.

For an accepted window it first asks `browser.windows.update` to maximize. When that call rejects or its returned state is not `maximized`, it updates left, top, width and height with `state: 'normal'`. Positive available width/height are checked, left/top only get a `typeof number` check, and fallback `screenWidth`/`screenHeight` values have no shape or positivity check. There are no finite or maximum bounds. A geometry-update rejection becomes `{ ok: false, error }`; a fulfilled geometry update becomes `{ ok: true }` without geometry readback. A rejected window lookup propagates to messaging. The content code suppresses error details. API availability and actual OS/browser behavior remain unqualified; [WXT configuration](../../../wxt.config.ts) alone does not establish runtime availability.

Every response without truthy `ok`, including an explicit refusal for a normal, multi-tab or already maximized window, and every messaging rejection falls through to local `window.moveTo(availLeft, availTop)` and `window.resizeTo(availWidth, availHeight)`. This fallback does not repeat the background popup/state guard. It returns `true` even when either method is absent or both calls are silently ignored; it returns `false` if a local movement/resize call throws. Synthetic-event dispatch failures are ignored. There is no timeout, cancellation, stale-context check, in-flight lock, completion readback, or deduplication, so enable plus page-load can make repeated requests, including completion after disable.

## Window, UI and privacy boundaries

The feature does not create a panel, label, SVG, keyboard handler, notification, or translated message. Its payload contains host-window screen geometry, not page DOM or account values. It has no `onDisable`, scope cleanup, geometry snapshot/restoration or session audit; `cleanupRequired` is false. Pending async work retains its window reference and can finish later. Automatic browser-state changes need review against the project's session-risk contract despite the inherited read declaration and default-on setting.

## Evidence and provenance

[module.entry.ts](module.entry.ts), [module.manifest.ts](module.manifest.ts), [module.definition.ts](module.definition.ts), [the background receiver](../../../entrypoints/background.ts), [WXT configuration](../../../wxt.config.ts), and [popup-window-auto-resizer.test.ts](../../../tests/popup-window-auto-resizer.test.ts) were read, not executed. The happy-dom fixture mocks messaging, movement/resize and window chrome. It asserts eligibility, monitor coordinates, the standalone guard helper and two dispatches from enable plus page-load. It does not execute the real background receiver, an actual resize, OS/browser policy, asynchronous lifecycle races or NetSuite UAT.

[module.contributors.ts](module.contributors.ts) declares only the collective RaccoDeck maintainers profile defined in [core/contributors.ts](../../core/contributors.ts). There is no inspiration declaration or individual-author evidence here.

## Follow-up

Follow-up product work should address session-risk classification, current-target validation, receiver refusals, truthful outcomes, cancellation and restoration. Validate Chromium/Firefox popup behavior, API availability, blocked local resizing, multi-monitor geometry and repeated lifecycle calls before claiming browser qualification.
