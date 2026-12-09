# Scripts, administration and File Cabinet

These tools assist with supported script, deployment, log and File Cabinet
pages. Read the individual module guide before activation. RaccoDeck is a beta;
its distributed packages start with features off and retain NetSuite's existing
role and permission boundaries.

## Common uses

- Inspect visible SuiteScript modules, entry points or script identifiers.
- Read supported deployment metadata and export visible execution-log rows.
- Navigate visible File Cabinet folders and files, or adjust the editor layout.
- Prepare documentation from visible template or customization information.

An analysis of visible source is not a complete dependency audit. Log exports
and inventories can be limited to loaded rows or supported sections. Check the
tool's scope before relying on the result.

## Keep operations deliberate

Editor layout and documentation tools do not themselves approve a save,
deployment or server operation. Opening a Suitelet or RESTlet can execute server
logic; inspect the destination and use only endpoints you are authorized to run.
Never include credentials, tokens, private keys or confidential source in a
shared report.

If a helper fails, record the feature, extension version, browser, page type and
steps. Check native controls and cleanup after disabling it. A screenshot of
the relevant panel can help after all account and business information has been
removed. Classic, Redwood and Next need separate compatibility checks.
