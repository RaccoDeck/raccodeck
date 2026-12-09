# Bundle Folder Names

Enriches SuiteApp and bundle folder IDs in the NetSuite File Cabinet with human-readable names and Redwood badges.

## Status

Experimental; non-destructive DOM enrichment with 24-hour client caching. Disabled by default.

## Overview

When SuiteApps or customization bundles are installed in NetSuite, their files and assets are stored in dedicated File Cabinet folders named simply by their ID (e.g. `Bundle 47138`, `Paquet 47138`, or subfolder `47138`). Administrators and SuiteScript developers inspecting the File Cabinet must manually navigate to the Bundle or SuiteApp manager to identify which application owns which folder.

`bundle-folder-names` automatically bridges this gap:
- **Intelligent Bundle Resolution:** Resolves installed bundles through NetSuite's client bridge (`suiteAppInfoBridge.listInstalledBundles`) or cached bundle inventories.
- **Client Cache with TTL:** Stores resolved bundle maps in client storage with a 24-hour expiration to minimize RPC requests.
- **Multilingual Recognition:** Detects bundle naming conventions across English, French, Spanish, Portuguese, and German (`Bundle`, `Paquet`, `Paquete`, `Pacote`, `Pakete`, `Lote`).
- **Redwood Visual Pill:** Attaches a discrete, accessible Oracle Redwood badge (`createSvgIcon('package')`) beside the folder name displaying the verified bundle name (e.g. `Bundle 47138 [Electronic Bank Payments]`).
- **Dynamic Tree Support:** Automatically decorates subfolders as the user expands tree nodes in the File Cabinet folder view.

## Supported Pages

- File Cabinet folder tree (`/app/common/media/mediaitemfolders.nl`)
- Individual folder detail and file lists (`/app/common/media/mediaitemfolder.nl`)
- Legacy File Cabinet browser (`/app/common/media/filecabinet.nl`).

## UI Standards & Coexistence

- Complies with Oracle Redwood styling (`border-radius: 4px`, clean border `#bfdbfe`, text `#1e40af`, background `#eff6ff`).
- Never mutates the underlying folder name or disrupts native NetSuite folder renaming or form submission.
- Uses shared DOM mutation observer bus (`subscribeDomMutations`) with clean unsubscribe on disable.

## Validation

- Tested with automated Vitest suites covering:
  - Multilingual bundle pattern matching.
  - Bridge response extraction and caching.
  - Redwood badge generation and DOM injection.
  - Folder tree dynamic expansion without memory leaks.
  - Full teardown restoring original DOM state.
