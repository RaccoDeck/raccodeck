# Chrome Web Store metadata

The Options **Inspired by** table shows current public Chrome Web Store signals for credited projects. The generated catalog contains the listing name, rating, rating count, user count, version, update date, developer name, and public developer email when available.

## Refresh the catalog

Run the scanner from the project root:

```powershell
npm run scan:cws
```

The scanner reads the Chrome Web Store URLs declared in `src/core/source-credit-profiles.ts`, requests the English public listing pages, and rewrites `src/core/chrome-web-store-metadata.json`. A successful run must report every declared listing as available.

Ratings, rating counts, and user counts are snapshots and may change between scans. Commit the generated catalog together with the profile or UI change that required the refresh.

## Add or correct a project

Update the canonical profile with:

- the exact Chrome Web Store URL;
- the current project and creator names;
- public contact links that can be verified from the listing or the project's official website;
- a verified homepage or GitHub repository when one exists.

Then refresh the catalog and run:

```powershell
npm test -- --run tests/chrome-web-store-metadata.test.ts tests/source-credits.test.ts tests/options-popup-ui.test.tsx
npm run compile
```

Do not retain an unverified historical project in the public catalog. If a listing has been transferred or renamed, remove the obsolete attribution and create or update only the current verifiable profile.
