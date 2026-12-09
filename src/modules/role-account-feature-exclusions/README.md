# Role/Account Feature Exclusions

Session-gated policy module for disabling selected RaccoDeck features on
specific NetSuite accounts, roles, environments, page types, or URL fragments.
The policy is a local JSON setting and only reduces RaccoDeck behavior; it does
not switch roles, navigate accounts, submit forms, or modify NetSuite data.

The module is disabled by default and requires explicit feature activation consent
gate before any persistent exclusion policy can affect other features. Invalid
JSON fails closed with zero active rules.

Example policy:

```json
{
  "rules": [
    {
      "id": "hide-exporters-in-demo-admin",
      "featureIds": ["record-exporter", "page-snapshot-exporter"],
      "accountIds": ["3050000"],
      "roles": ["Example Services - Chef de projet"],
      "reason": "Keep demo-role exports quiet during UAT"
    }
  ]
}
```
