import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const absorbedModules = [
  {
    folder: 'account-switcher-collapse',
    title: 'Account Switcher Collapse',
    successor: 'role-account-switcher',
    reason: "Le repliage et le compactage du sélecteur de compte ont été intégrés dans le composant d'en-tête unifié role-account-switcher afin d'éviter les conflits d'empilement z-index."
  },
  {
    folder: 'account-switcher-grouping',
    title: 'Account Switcher Grouping',
    successor: 'role-account-switcher',
    reason: "Le regroupement intelligent des comptes par type d'environnement (Sandbox, Production, Release Preview) fait désormais partie intégrante du sélecteur unifié."
  },
  {
    folder: 'advanced-pdf-editor-enhancements',
    title: 'Advanced PDF Editor Enhancements',
    successor: 'advanced-pdf-template-documenter',
    reason: "Les assistances d'édition pour modèles de documents PDF/HTML ont été regroupées avec l'outil de documentation et de diff de templates avancés."
  },
  {
    folder: 'coloured-field-groups',
    title: 'Coloured Field Groups',
    successor: 'fixed-sublist-headers',
    reason: "La colorisation visuelle des en-têtes et groupes de champs est désormais gérée de façon coordonnée dans le moteur d'affichage des sous-listes et formulaires."
  },
  {
    folder: 'csv-response-viewer',
    title: 'CSV Response Viewer',
    successor: 'csv-import-status-exporter',
    reason: "La visualisation détaillée des réponses d'import CSV et des erreurs de ligne a été fusionnée dans l'outil global de suivi et d'export des imports CSV."
  },
  {
    folder: 'fixed-sublist-column',
    title: 'Fixed Sublist Column',
    successor: 'fixed-sublist-headers',
    reason: "Le figeage des premières colonnes de sous-listes fonctionne de concert avec le figeage des en-têtes pour garantir un alignement de défilement parfait."
  },
  {
    folder: 'fixed-tabs',
    title: 'Fixed Tabs',
    successor: 'fixed-sublist-headers',
    reason: "L'ancrage fixe des onglets de formulaires lors du défilement est unifié avec le module de gestion géométrique des en-têtes pour éviter les chevauchements."
  },
  {
    folder: 'load-n-module',
    title: 'Load N Module',
    successor: 'console-module-loader',
    reason: "Le chargement dynamique des modules SuiteScript N/* en console de débogage est géré nativement au sein de console-module-loader."
  },
  {
    folder: 'more-record-actions',
    title: 'More Record Actions',
    successor: 'contextual-actions-toolbar',
    reason: "L'injection de boutons d'actions supplémentaires sur les fiches d'enregistrements est rationalisée au sein de la barre d'outils contextuelle unique."
  },
  {
    folder: 'quick-load-record',
    title: 'Quick Load Record',
    successor: 'record-direct-navigator',
    reason: "L'accès direct et rapide à un enregistrement par son identifiant numérique a été fusionné dans l'outil complet de navigation directe."
  },
  {
    folder: 'record-to-console',
    title: 'Record To Console',
    successor: 'console-module-loader',
    reason: "L'export immédiat de l'objet currentRecord vers la console développeur fait partie des raccourcis du pont console-module-loader."
  },
  {
    folder: 'role-finder',
    title: 'Role Finder',
    successor: 'role-account-switcher',
    reason: "La recherche et le filtrage rapide des rôles par mot-clé sont directement intégrés dans la barre de recherche du sélecteur unifié."
  },
  {
    folder: 'saved-search-split-view',
    title: 'Saved Search Split View',
    successor: 'in-search-preview',
    reason: "La vue fractionnée (split-view) des résultats de recherche enregistrée est unifiée avec l'outil de prévisualisation en direct in-search-preview."
  },
  {
    folder: 'saved-search-templates',
    title: 'Saved Search Templates',
    successor: 'saved-search-exporter',
    reason: "La gestion des gabarits et templates de recherches sauvegardées est centralisée dans l'outil d'export et de documentation de recherches."
  },
  {
    folder: 'script-upload',
    title: 'Script Upload',
    successor: 'script-file-lab',
    reason: "Le téléversement direct de fichiers de script vers le File Cabinet depuis la fiche de script est désormais une fonction de script-file-lab."
  },
  {
    folder: 'smaller-dropdown-options',
    title: 'Smaller Dropdown Options',
    successor: 'fixed-sublist-headers',
    reason: "Le compactage ergonomique des listes déroulantes NetSuite est centralisé avec les règles de densité d'interface de fixed-sublist-headers."
  },
  {
    folder: 'smaller-navigation-options',
    title: 'Smaller Navigation Options',
    successor: 'fixed-sublist-headers',
    reason: "La réduction de l'espacement des menus de navigation est intégrée au style ergonomique unifié."
  },
  {
    folder: 'smaller-sublist-headers',
    title: 'Smaller Sublist Headers',
    successor: 'fixed-sublist-headers',
    reason: "La réduction de la hauteur des en-têtes de sous-listes est une option directe intégrée au module fixed-sublist-headers."
  },
  {
    folder: 'suitelet-actions',
    title: 'Suitelet Actions',
    successor: 'suitelet-context-panel',
    reason: "Le déclenchement d'actions contextuelles sur les Suitelets est unifié dans le volet d'inspection et de scaffolding suitelet-context-panel."
  },
  {
    folder: 'wf-coloured-transitions',
    title: 'Workflow Coloured Transitions',
    successor: 'workflow-field-finder',
    reason: "La colorisation distinctive des transitions et états SuiteFlow est consolidée avec l'inspecteur de flux workflow-field-finder."
  },
  {
    folder: 'workflow',
    title: 'Workflow Helper',
    successor: 'workflow-field-finder',
    reason: "Les assistances génériques sur les diagrammes de workflows ont été regroupées pour éviter les doublons d'observateurs DOM sur le canvas SuiteFlow."
  },
  {
    folder: 'workflow-searcher',
    title: 'Workflow Searcher',
    successor: 'workflow-field-finder',
    reason: "La recherche rapide d'états, d'actions et de champs de workflow est le moteur de recherche principal de workflow-field-finder."
  }
];

const root = process.cwd();

for (const m of absorbedModules) {
  const content = `# ${m.title} (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[${m.successor}](../${m.successor}/README.md)**.
> Sa définition source (\`module.definition.ts\`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : ${m.reason}
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[${m.successor}](../${m.successor}/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour \`${m.folder}\` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de ${m.successor}](../${m.successor}/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : \`${m.folder}\`
- **Statut plateforme** : \`absorbed\`
- **Module canonique successeur** : \`${m.successor}\`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
`;

  const dest = join(root, 'src/modules', m.folder, 'README.md');
  writeFileSync(dest, content, 'utf8');
  console.log(`Created: ${dest}`);
}

console.log(`All ${absorbedModules.length} absorbed READMEs generated successfully.`);
