# File Cabinet Navigator

Lists visible File Cabinet file, folder, and media links from the current
NetSuite page. The module is default-off and export-scoped.

The association panel groups visible related script records/deployments, related
files/media, and folder links for read-only tree navigation. Links are explicit
user actions only.

## Safety

- Reads only current DOM links and current URL context.
- Sanitizes sensitive URL parameters and strips edit-mode parameters from copied
  and rendered links.
- Ignores cross-origin File Cabinet or script links.
- Does not crawl File Cabinet, fetch hidden source, upload, edit, save, delete,
  or open generated Suitelet/RESTlet URLs.
