# `soap-log-modal-viewer`

## Purpose

Open visible SOAP request or response links in a RaccoDeck modal, format the XML
as text, and allow an explicit clipboard copy without forcing a download.

## Clean-room source

The functional idea is credited through `module.inspirations.ts`. The module
uses only reviewed same-origin links already visible on a confirmed integration
log page.

## Safety

- Risk level: `export`
- NetSuite APIs used: visible DOM and bounded same-origin fetch
- Default enabled: no
- Cleanup required: yes

Unrelated integration pages, cross-origin links, non-XML responses, and
oversized payloads must be rejected.

## Credits

Contributors and clean-room inspiration are declared in the sibling metadata
files.

## UAT

Validate on SOAP usage-log pages in Classic and Redwood. Test a request, a
response, a permission failure, modal Escape/close behavior, clipboard copy,
and complete cleanup after disable.
