# RaccoDeck — Chrome beta quick start

RaccoDeck is a modular toolbox for NetSuite. This package is a private beta for
colleague testing, not a Chrome Web Store release. It is the renamed continuation
of NetSuite PowerToys, not a second extension to run alongside it.

**On a new installation, every feature starts disabled.** This includes page
launchers such as Command Center. Open Options to choose what to test. Updating
an existing installation preserves explicitly saved feature choices; it does
not reset that installation to all-off.

## Before you start

- Use current stable **Google Chrome on desktop**. The package requires Chrome
  135 or newer; that minimum is not a claim of testing every Chrome version.
- Use a NetSuite account and browser profile approved for your work. Prefer an
  approved sandbox and a read-only test scenario. This package accepts HTTPS
  `*.netsuite.com` pages, including sandbox accounts on that domain, but not
  internal `*.netsuite-staging.com` environments.
- If your organization blocks unpacked extensions or Developer mode, ask IT.
  Do not bypass browser policy or disable security protection.
- Save or finish any unsaved NetSuite work before installation, page reloads,
  updates, or stopping a test.

You do **not** need Node.js, npm, source code, a build command, or a local server.
“Portable” means that the ready-built extension files can be shared; Chrome
settings remain local to the browser profile and do not travel with this folder.

## Install the package

1. Extract the entire ZIP into a stable folder you intend to keep, for example
   `Documents\RaccoDeck-Beta`. Do not load it from inside the ZIP or a temporary
   preview folder.
2. In Chrome's address bar, enter `chrome://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the extracted **`chrome-extension`** folder.
   This is the folder containing `manifest.json`, not its parent folder.
5. Check that the **RaccoDeck** card appears without an installation error.
   Optionally pin RaccoDeck through Chrome's Extensions menu for easy access.

Keep the extracted folder in place while the extension is installed. Moving,
renaming, or deleting it can break loading or change installation identity.
Do not use **Pack extension** or try to install a CRX file.

These are Chrome's supported steps for
[loading an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).

## Choose your first feature

1. At `chrome://extensions`, open RaccoDeck's **Details**, then **Extension
   options**. This route works even when every RaccoDeck feature is off.
2. In the Options sidebar, choose **Language → English** if desired. This changes
   RaccoDeck labels only, not NetSuite's language, data, or business formats.
3. On a fresh installation, the **Enabled** count should be **0**. If it is not,
   stop and check whether this Chrome profile already has saved
   settings. Do not import someone else's configuration to get started.
4. Open **Modules**, search for the feature in your agreed test plan, and read its
   description, risk, requirements, and compatibility notes. Start with one
   reviewed read-only feature. The **Read-only** filter helps you browse; a
   label alone is not a safety certification.
5. Enable that feature's individual switch. Review any dependency or permission
   prompt before accepting it, and wait for activation to finish. Avoid role
   presets and bulk enabling during initial testing.
6. After saving any unsaved work, open or reload a clean NetSuite page suited to
   that feature. An enabled feature may be inapplicable to the current page or
   blocked by the current role. Do not switch to Administrator just to bypass
   an access limitation.

If a manual tool needs Command Center or another launcher, follow its listed
requirements and enable only the agreed launcher too. A missing page launcher
on an all-off installation is expected, not an installation failure.

## Permissions and data

The extension requests NetSuite site access and core browser capabilities for
local settings, scheduling, its side panel, and page interaction. These browser
permissions exist even while all features are off. Context-menu and tab-group
capabilities are optional and requested when their owning features are enabled
from Options.

Some tools need Chrome's user-script capability for page operations. **Only if
the feature you intend to test requires it**, open **Details → Allow User
Scripts** for RaccoDeck in Chrome 138 or newer. Earlier supported versions use
Developer mode for this capability. Do not change it if IT policy prohibits it.
See [Chrome's user-script permission guidance](https://developer.chrome.com/docs/extensions/reference/api/userScripts#enable_usage_of_the_userscripts_api).

This package contains application files, not the sender's browser profile, personal
configuration, account logs, or login credentials. RaccoDeck does not collect
telemetry or automatically send feedback to its maintainer. However, **activated
features can read, export, or change data within your authenticated NetSuite
session**, depending on the tool. Some can also change browser or session state.
Keep write, destructive, debug, and session tools off unless a specific test has
been agreed. Do not assume that a local export or screenshot is anonymous.

Review the included `PRIVACY.txt` before testing. Your organization's data-handling
rules still apply to settings, downloaded files, clipboard contents, and images.

## Update without losing your choices

There is no automatic update service for this unpacked beta. Use only a new
package from the same trusted project distribution channel.

1. Save your work. If you want a private settings backup, open **Overview →
   Export Config (JSON)** in Options. It contains feature switches and settings,
   not a full backup of histories, language, or browser permission grants. It
   may reveal custom labels or other local values: keep it private.
2. Keep the same Chrome profile, extension card, and installation path. If you
   already use NetSuite PowerToys, confirm your existing installation path
   before migrating; do not install this as a second copy or remove the old card.
3. Disable the extension temporarily. Replace the contents of the existing
   `chrome-extension` folder with the new package's complete `chrome-extension`
   contents, without creating another nested folder. Retain the prior package
   separately if you need an agreed rollback.
4. Enable the extension again on the same card. If Chrome offers **Reload**, use
   it to refresh the loaded files. Check the version on that card and reopen
   Options to verify your choices.
5. Reload your NetSuite tabs only after saving any unsaved work.

A new directory or removal/reinstallation can produce a new extension ID with
separate storage. An update is not a fresh install: saved enabled choices remain
enabled. Do not import a backup without reviewing what it will activate.

## Troubleshooting and stopping a test

- **“Manifest missing” or installation failure:** select the extracted
  `chrome-extension` folder containing `manifest.json`; check Chrome's version
  and any organization policy. Report the redacted error through the agreed beta support channel if it persists.
- **No change on a NetSuite page:** check the selected feature, its requirements,
  the page/role compatibility, and Chrome's site-access setting for the intended
  NetSuite site. Save work before reloading the page. Do not grant unrelated
  website access.
- **A feature fails or affects another tool:** turn off that feature in Options.
  Save work and reload the page to verify native behavior. Report the combination
  of features involved; do not enable more features to try to resolve it.
- **Stop all testing:** turn off RaccoDeck at `chrome://extensions`. After saving
  work, reload the affected NetSuite tabs. Use **Remove** only when you intend to
  uninstall; removal can discard the extension's locally stored settings.

Classic, Redwood, and Next do not support every tool equally. Embedded forms,
native JET components, account permissions, and other installed extensions can
affect behavior. Beta labels and compatibility declarations do not establish
that your exact account workflow has been tested. This is a Chrome package;
Firefox, mobile browsers, and store distribution are outside this guide.

## Send feedback

Use the private support channel agreed with the package distributor. There is no automatic report submission to rely on.

Include the package/version, Chrome version, feature name, page type and UI
(Classic, Redwood, or Next if known), the steps taken, expected versus actual
behavior, and whether disabling the feature restores normal behavior. Mention
other enabled features if the issue involves coexistence.

Redact account identifiers, people, record values, query parameters, and other
confidential content in screenshots or excerpts. Never send cookies, tokens,
passwords, authentication headers, full network captures, or “Copy as cURL /
PowerShell” requests. For a suspected security issue, request a private maintainer
handoff first; do not publish its details or attach business data.

RaccoDeck is an independent community project, not an Oracle-supported product.
The included `LICENSE.txt` contains its MIT license terms.
