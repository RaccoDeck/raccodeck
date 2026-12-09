# Participate in RaccoDeck

RaccoDeck is an open-source project in active development. Start with a tool
you use and help improve it, test it on a NetSuite interface you have access to,
or take on its ongoing maintenance.

## Test the beta

Build the extension using the [source installation instructions](../README.md#build-from-source) and try the tools you
want to test in a NetSuite test account. Enable only the tools being tested.

If you received the portable Chrome package, follow the [installation guide](guides/CHROME_PORTABLE_GUIDE.md).
On a fresh installation every tool in that package starts disabled. Keep the
extracted folder in a stable location for manual updates and browser reloads.

In a [GitHub issue](https://github.com/RaccoDeck/raccodeck/issues), report the
extension version, browser version, NetSuite interface, feature,
steps, expected result and actual result. Remove customer data, account IDs and
personal information from examples and screenshots. For a vulnerability,
follow the [security reporting instructions](../SECURITY.md).
Use a test environment and avoid write-capable tools unless a specific test
scenario has been agreed. Passing package checks does not certify every tool
or every Classic, Redwood or Next page.

## Propose a change

Contributions include code, tests, documentation, translations, design, and
new modules. Look for an existing [issue](https://github.com/RaccoDeck/raccodeck/issues)
or open one to discuss a larger change. For a focused fix, fork the repository,
make the change on a branch, and open a pull request. Describe what changed and
list the checks you ran and any NetSuite interfaces you tested.

New modules follow the shared lifecycle, UI, localization, security and
coexistence contracts. Creating a module does not automatically assign its
maintenance. See [CONTRIBUTING](../CONTRIBUTING.md) and
[governance](../GOVERNANCE.md).

## Help maintain a module

Open an issue naming the module you’d like to maintain and what you can take on,
such as triaging issues, reviewing changes, or retesting it across NetSuite
interfaces. Start with a focused contribution so there’s a concrete change to
review together. The project maintainers agree on the scope, responsibilities,
availability, and matching permissions with you. See [maintainer roles](../GOVERNANCE.md#maintainer-roles)
and [current assignments](MAINTAINERS.md).
