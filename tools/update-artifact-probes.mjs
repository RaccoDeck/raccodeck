import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const uatPath = join(root, 'docs/UAT_EXHAUSTIVE_3_MODES.md');
const artifactPath = join(root, '.local', 'uat-complet-200-features-3-modes.md');

let content = readFileSync(uatPath, 'utf8');

const probeSection = `
---

## 3. Résultats des Sondes DOM en Direct (Compte \`TD3050000\`)

Une campagne de sondage DOM in situ a été exécutée sur les 4 contextes d'écran majeurs de l'instance NetSuite :

### 3.1 Formulaire Transactionnel Classique Direct (\`salesord.nl?noNextRedirect=T\`)
- **Structure des Champs** : 140 conteneurs \`.uir-field-wrapper\` (100%), 138 \`.uir-field\` (100%), 150 \`[id$="_fs"]\` (100%), titre \`h1.uir-record-type\` ("Sales Order").
- **Sous-listes & Boutons** : 10 conteneurs \`.uir-machine-table-container\` (100%), 2 \`tr.uir-machine-headerrow\` (Item & Shipping), 1 \`#item_splits\`, 73 boutons \`button.uir-button\` (Save, Cancel, Fulfill...).
- **RaccoDeck Actif en Direct** :
  - Runtime \`data-nsp-content-runtime="3b51887b-2dba-44df-8c91-3bd0c6e86b85"\`.
  - **128 badges \`field-id-overlay\` injectés avec succès** dans leurs Shadow DOMs isolés (\`<span class="nsp-field-id-badge-wrap"><button class="nsp-rds-button nsp-field-id-badge">\`).
  - Hotspot Focus Mode actif (\`#nsp-focus-mode-hotspot\`).

### 3.2 Fiche Commande sous NetSuite Next (\`/next/app/accounting/transactions/salesord.nl\`)
- **Host Oracle JET 29** : \`<ns-ui-host class="oj-complete">\`, \`.ns-ui-omni-box-bottom-bar\`, Web Components JET (\`<oj-sp-pillar-theme>\`, \`<oj-sp-ask-oracle>\`).
- **Pont Iframe \`#classicIframe\`** : \`<iframe id="classicIframe" class="ns-ui-toolkit-classic-iframe">\` hébergeant \`/app/accounting/transactions/salesord.nl?whence=&noNextRedirect=T&classicIframe=T...\`.
- **Résolution DOM dans l'iframe** : **100% identique au mode Classique** (140 wrappers, 138 champs, 150 spans _fs, 10 machines, 73 boutons).
- **RaccoDeck dans l'Iframe** : Détecté et injecté avec succès (\`data-nsp-content-runtime="abb0099f-..."\`, \`data-classic-iframe="true"\`, \`data-hybrid-mode="true"\`), barre d'outils contextuelle \`#nsp-contextual-actions-toolbar\` active dans l'iframe.

### 3.3 Tableau de Bord NetSuite Next (\`/next/app/center/card.nl\`)
- **Shell JET** : \`.ns-ui-omni-box-bottom-bar\` (1), \`button[data-testid="omni-box-role-avatar-button"]\` (1, rôle "NPUB - Administrator"), Omnibox recherche \`div[role="combobox"][aria-label="Search or ask a question"]\`, drawer IA Ask Oracle \`<oj-sp-ask-oracle>\`.
- **Rupture DOM Constatée** : Absence totale de \`#div__header\` et \`Popover\` Redwood.
- **Iframe Interne** : Tableaux de bord hérités encapsulés dans \`<iframe id="classicIframe">\` avec leur propre runtime RaccoDeck (\`data-nsp-content-runtime="85d5d6bb..."\`).

### 3.4 Tableau de Bord Redwood (\`card.nl?sc=-29&noNextRedirect=T\`)
- **En-tête** : \`#div__header\` présent.
- **Modules RaccoDeck Observés Actifs en Direct** :
  - \`#nsp-perf-analyser-badge\` (Performance Analyser badge avec statut \`nsp-perf-good\`)
  - \`#nsp-formula-debugger-btn\` (Bouton flottant "Debug Formula" fixe en bas à droite avec icône SVG, z-index 87)
  - \`#nsp-dashboard-portlet-refresher\`
  - \`#nsp-contextual-actions-toolbar\` (\`.nsp-qat-host.nsp-qat-redwood-item\`)
  - \`.nsp-maxlength-counter\`
  - \`.uir-list-table-container.nsp-fixed-sublist-active\`
  - \`#nsp-focus-mode-hotspot\` & \`#nsp-session-timeout-notice\`
`;

content = content.replace('\n## 3. Matrice Détaillée par Module (204 Features)', probeSection + '\n## 4. Matrice Détaillée par Module (204 Features)');
content = content.replace('\n## 4. Protocole de Validation Humaine [HUMAN-VERIFY]', '\n## 5. Protocole de Validation Humaine [HUMAN-VERIFY]');

writeFileSync(uatPath, content, 'utf8');
writeFileSync(artifactPath, content, 'utf8');
console.log('Updated UAT matrix and artifact with live probe results.');
