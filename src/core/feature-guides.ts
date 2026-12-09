import type { FeatureGroupKey, RegisteredFeatureDefinition } from './feature-contract';
import {
  getEnrichedModuleGuide,
  type ModulePersona,
  type ModuleMaturity,
} from './generated/module-guides';

export interface GuideScreenshotSlot {
  description: string;
  fileName: string;
  label: string;
}

export type NetSuiteUiStyle = 'all' | 'classic' | 'redwood' | 'next';

export interface FeatureGuide {
  everydayUse: string[];
  failSignals: string[];
  featureId: string;
  passCriteria: string[];
  prerequisites: string[];
  safetyNotes: string[];
  screenshotSlots: GuideScreenshotSlot[];
  uatSteps: string[];
  commonUatSteps?: readonly string[];
  classicUatSteps?: readonly string[];
  redwoodUatSteps?: readonly string[];
  nextUatSteps?: readonly string[];
  isDomDependent?: boolean;
  surface?: string;
  intent?: string;
  personas?: readonly ModulePersona[];
  compatibilitySummary?: string;
  inspirations?: string;
  maturity?: ModuleMaturity;
}

export const featureGroupLabels: Record<FeatureGroupKey, string> = {
  'core-surfaces': 'RaccoDeck Core Surfaces',
  experimental: 'Unclassified experiments',
  'ui-enhancements': 'UI Enhancements',
  'qol': 'Quality of Life',
  'record-editing': 'Record Editing',
  'record-viewing': 'Record Viewing',
  'developer-tools': 'Developer Tools',
  'file-cabinet': 'File Cabinet',
  'saved-searches': 'Saved Searches & Exports',
  'navigation': 'Navigation & Session',
};

export const featureGroupOrder: FeatureGroupKey[] = [
  'core-surfaces',
  'ui-enhancements',
  'qol',
  'record-editing',
  'record-viewing',
  'developer-tools',
  'file-cabinet',
  'saved-searches',
  'navigation',
  'experimental',
];

function surfaceEverydayUse(feature: RegisteredFeatureDefinition, locale = 'en'): string[] {
  if (locale === 'fr') {
    if (feature.surface === 'launcher') {
      return [
        'Ouvrir NetSuite et appuyer sur Ctrl/Cmd+Maj+K pour ouvrir le Centre de Commande.',
        `Rechercher cette fonctionnalité par nom, ID ou mot-clé, puis ouvrir ${feature.id}.`,
        'Utiliser uniquement les boutons de copie/ouverture visibles correspondant à la tâche en cours.',
      ];
    }
    if (feature.surface === 'inline') {
      return [
        'Ouvrir les Options, activer ce module, puis rafraîchir ou revisiter la page NetSuite cible si elle est déjà ouverte.',
        'Utiliser le contrôle injecté directement sur la page NetSuite.',
        'Désactiver le module après le test si la fonctionnalité est sensible au layout ou expérimentale.',
      ];
    }
    if (feature.surface === 'background') {
      return [
        'Ouvrir les Options et activer ce module uniquement dans le profil de navigateur dédié à NetSuite.',
        'Accorder les autorisations navigateur optionnelles uniquement lorsque le navigateur le demande explicitement.',
        'Valider le comportement en arrière-plan sur des onglets NetSuite et hors-NetSuite avant de le laisser activé.',
      ];
    }
    return [
      'Ouvrir les Options et vérifier la description du module, le niveau de risque, les paramètres et crédits.',
      'Activer le module uniquement après avoir compris la page NetSuite ciblée et le comportement attendu.',
    ];
  }

  if (feature.surface === 'launcher') {
    return [
      'Open NetSuite and press Ctrl/Cmd+Shift+K to open the Command Center.',
      `Search for this feature by name, id, group, or keyword, then open ${feature.id}.`,
      'Use only the visible copy/open buttons that match the task you are doing.',
    ];
  }

  if (feature.surface === 'inline') {
    return [
      'Open Options, enable this module, then refresh or revisit the target NetSuite page if the UI is already loaded.',
      'Use the injected control in place on the NetSuite page.',
      'Disable the module after testing if the feature is layout-sensitive or experimental.',
    ];
  }

  if (feature.surface === 'background') {
    return [
      'Open Options and enable this module only in the browser profile used for NetSuite work.',
      'Grant optional browser permissions only when the browser asks for the specific capability.',
      'Validate the background behavior on NetSuite and non-NetSuite tabs before leaving it enabled.',
    ];
  }

  return [
    'Open Options and review the module description, risk level, settings, contributors, and funding links.',
    'Enable the module only when the target NetSuite page and expected behavior are understood.',
  ];
}

function surfaceUatSteps(feature: RegisteredFeatureDefinition, locale = 'en'): string[] {
  if (locale === 'fr') {
    const common = [
      'Noter le mode d\'interface NetSuite : Classic, Redwood ou Next.',
      'Noter le type de page exact et l\'URL assainie, sans paramètres sensibles.',
    ];

    if (feature.surface === 'launcher') {
      return [
        ...common,
        'Ouvrir la fonctionnalité depuis le Centre de Commande.',
        'Vérifier qu\'un seul panneau s\'ouvre, que le titre et la description correspondent, et qu\'aucun panneau résiduel n\'apparaît.',
        'Exécuter l\'action principale de lecture/export et inspecter le résultat affiché.',
        'Si une action de copie existe, vérifier la structure du contenu dans le presse-papiers et l\'absence de code script indésirable.',
        'Fermer avec Échap, rouvrir et vérifier l\'absence d\'état figé ou de modal en double.',
      ];
    }

    if (feature.surface === 'inline') {
      return [
        ...common,
        'Activer uniquement ce module dans les Options.',
        'Vérifier que le contrôle injecté apparaît une seule fois sur la cible prévue et nulle part ailleurs.',
        'Interagir avec le contrôle injecté (défilement, redimensionnement, focus le cas échéant).',
        'Désactiver le module et vérifier que les nœuds DOM, styles et écouteurs injectés sont immédiatement retirés.',
        'Recharger la page et confirmer que la fonctionnalité ne persiste pas une fois désactivée.',
      ];
    }

    if (feature.surface === 'background') {
      return [
        ...common,
        'Activer uniquement ce module d\'arrière-plan dans les Options.',
        'Vérifier les permissions navigateur requises et le comportement hors navigateur supporté.',
        'Tester le flux navigateur sur des onglets NetSuite et sur un onglet hors NetSuite.',
        'Désactiver le module et vérifier que l\'état UI du navigateur est nettoyé.',
      ];
    }

    return [
      ...common,
      'Vérifier la ligne d\'options, les paramètres, les crédits et le guide de la fonctionnalité.',
      'Modifier un paramètre, le réinitialiser et confirmer la restauration de la valeur par défaut.',
    ];
  }

  const common = [
    'Record the NetSuite UI mode as Classic/refreshed, Redwood, or Next.',
    'Record the exact page type and sanitized URL pattern, not a full URL containing sensitive parameters.',
  ];

  if (feature.surface === 'launcher') {
    return [
      ...common,
      'Open the feature from the Command Center.',
      'Verify one panel opens, the panel title and description match the selected feature, and no legacy bottom-right panel appears.',
      'Run the primary read/export action and inspect the visible result.',
      'If there is a copy action, inspect the clipboard content for structure and for absence of NetSuite script/style noise.',
      'Close with Esc, reopen, and verify no duplicate modal or stale state remains.',
    ];
  }

  if (feature.surface === 'inline') {
    return [
      ...common,
      'Enable only this module in Options.',
      'Verify the injected control appears once on the intended target and nowhere on unrelated fields/pages.',
      'Interact with the injected control, including scroll/resize/focus cases when relevant.',
      'Disable the module and verify injected DOM nodes, styles, listeners, and temporary inline styles are removed.',
      'Reload the page and confirm the feature does not persist when disabled.',
    ];
  }

  if (feature.surface === 'background') {
    return [
      ...common,
      'Enable only this background module in Options.',
      'Verify required browser permissions and unsupported browser behavior.',
      'Exercise the browser-level workflow on NetSuite tabs and one non-NetSuite tab.',
      'Disable the module and verify browser UI state is cleaned up or no longer changes.',
    ];
  }

  return [
    ...common,
    'Verify the Options UI row, settings, credits, and guide content are accurate.',
    'Change one setting, reset it, and confirm the default is restored.',
  ];
}

function featurePrerequisites(feature: RegisteredFeatureDefinition, locale = 'en'): string[] {
  if (locale === 'fr') {
    return [
      'Utiliser la dernière version compilée et rechargée de l\'extension non empaquetée.',
      `Cibler une page NetSuite correspondant à : ${feature.matchPatterns?.join(', ') || 'pages NetSuite enregistrées'}.`,
      `Confirmer le niveau de risque avant de tester : ${feature.riskLevel}.`,
    ];
  }
  return [
    'Use the latest built and reloaded unpacked extension.',
    `Target a NetSuite page matching: ${feature.matchPatterns?.join(', ') || 'registered NetSuite pages'}.`,
    `Confirm risk level before testing: ${feature.riskLevel}.`,
  ];
}

function defaultPassCriteria(locale = 'en'): string[] {
  if (locale === 'fr') {
    return [
      'La fonctionnalité reste désactivée par défaut sauf si elle fait partie intégrante de la plateforme.',
      'Le comportement attendu fonctionne sur la page Classic/Redwood documentée sans écriture intempestive.',
      'Toutes les opérations asynchrones déclenchées affichent un retour visuel (chargement / succès / erreur).',
      'Les captures d\'écran sont anonymisées avant tout partage ou commit.',
    ];
  }
  return [
    'Feature remains disabled by default unless intentionally part of the shell/platform.',
    'Expected behavior works on the documented Classic/Redwood target page without writes.',
    'All user-triggered async work shows local busy/success/error feedback.',
    'Screenshots are sanitized before they are committed or shared.',
  ];
}

function defaultFailSignals(locale = 'en'): string[] {
  if (locale === 'fr') {
    return [
      'La fonctionnalité apparaît sur une page NetSuite non liée ou en dehors de NetSuite.',
      'L\'interface duplique des contrôles après réouverture, défilement ou changement de sous-onglet.',
      'La fermeture ou désactivation laisse des nœuds DOM injectés, styles ou timers résiduels.',
      'Les données copiées contiennent des informations masquées ou du code de script NetSuite non souhaité.',
    ];
  }
  return [
    'The feature appears on an unrelated NetSuite page or outside NetSuite.',
    'The UI duplicates controls after reopening, scrolling, or changing subtabs.',
    'Disable or close leaves injected nodes, styles, timers, or stale browser state behind.',
    'Copied output includes hidden data, executable NetSuite script text, or unrelated page layout noise.',
  ];
}

function riskSafetyNotes(feature: RegisteredFeatureDefinition, locale = 'en'): string[] {
  if (locale === 'fr') {
    const notes = ['Utiliser des données de test ou de démonstration lors des captures d\'écran ou copies de sortie.'];
    if (feature.riskLevel === 'export') {
      notes.push('Considérer les exports JSON, CSV, Markdown, URLs et captures comme sensibles car ils peuvent contenir des données visibles.');
    }
    if (feature.riskLevel === 'write' || feature.riskLevel === 'destructive') {
      notes.push('Ne pas exécuter de recette UAT en direct sans confirmation explicite du compte et plan de test d\'écriture.');
    }
    if (feature.experimental) {
      notes.push('Cette fonctionnalité est expérimentale ; la laisser désactivée par défaut et documenter tout problème de layout.');
    }
    if (!feature.browserSupport.firefox) {
      notes.push('Firefox n\'est pas supporté pour ce module ; enregistrer Firefox comme non applicable plutôt qu\'en échec.');
    }
    return notes;
  }

  const notes = ['Use demo/test-drive data when capturing screenshots or copying output.'];
  if (feature.riskLevel === 'export') {
    notes.push('Treat copied JSON, CSV, Markdown, URLs, and screenshots as sensitive because visible record/search values may be included.');
  }
  if (feature.riskLevel === 'write' || feature.riskLevel === 'destructive') {
    notes.push('Do not run live UAT without an explicit write/destructive test plan and account confirmation.');
  }
  if (feature.experimental) {
    notes.push('This feature is experimental; keep it disabled by default and document every selector/layout mismatch.');
  }
  if (!feature.browserSupport.firefox) {
    notes.push('Firefox is not supported for this feature; record Firefox as not applicable instead of failed.');
  }
  return notes;
}

function screenshotSlots(feature: RegisteredFeatureDefinition): GuideScreenshotSlot[] {
  const baseName = feature.id.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  if (feature.surface === 'launcher') {
    return [
      {
        description: 'Command Center with this feature selected. Redact record names, entity names, amounts, and URLs.',
        fileName: `${baseName}-panel-redacted.png`,
        label: 'Feature panel',
      },
      {
        description: 'Primary result or empty state after running the read/export action. Redact all business data.',
        fileName: `${baseName}-result-redacted.png`,
        label: 'Result state',
      },
    ];
  }

  if (feature.surface === 'inline') {
    return [
      {
        description: 'Target NetSuite UI before enabling the module. Redact labels/values if they contain account data.',
        fileName: `${baseName}-before-redacted.png`,
        label: 'Before enable',
      },
      {
        description: 'Injected control after enable. Keep focus on extension UI, not business data.',
        fileName: `${baseName}-after-redacted.png`,
        label: 'After enable',
      },
    ];
  }

  return [
    {
      description: 'Options setting or browser-level state used to validate the feature. Avoid profile/account identifiers.',
      fileName: `${baseName}-settings-redacted.png`,
      label: 'Settings and browser state',
    },
  ];
}

export function buildFeatureGuide(feature: RegisteredFeatureDefinition, locale = 'en'): FeatureGuide {
  const enriched = getEnrichedModuleGuide(feature.id);
  const documentedUat = enriched && enriched.uatSteps.length > 0 ? enriched : undefined;

  return {
    everydayUse: enriched && enriched.guideSteps.length > 0 ? Array.from(enriched.guideSteps) : surfaceEverydayUse(feature, locale),
    failSignals: enriched && enriched.failSignals.length > 0 ? Array.from(enriched.failSignals) : defaultFailSignals(locale),
    featureId: feature.id,
    passCriteria: enriched && enriched.passCriteria.length > 0 ? Array.from(enriched.passCriteria) : defaultPassCriteria(locale),
    prerequisites: featurePrerequisites(feature, locale),
    safetyNotes: riskSafetyNotes(feature, locale),
    screenshotSlots: screenshotSlots(feature),
    uatSteps: enriched && enriched.uatSteps.length > 0 ? Array.from(enriched.uatSteps) : surfaceUatSteps(feature, locale),
    commonUatSteps: documentedUat?.commonUatSteps,
    classicUatSteps: documentedUat?.classicUatSteps,
    redwoodUatSteps: documentedUat?.redwoodUatSteps,
    nextUatSteps: documentedUat?.nextUatSteps,
    isDomDependent: enriched ? enriched.isDomDependent : feature.netSuiteApis.includes('dom'),
    surface: enriched?.surface ?? feature.surface,
    intent: enriched?.intent,
    personas: enriched?.personas,
    compatibilitySummary: enriched?.compatibilitySummary,
    inspirations: enriched?.inspirations,
    maturity: enriched?.maturity,
  };
}

export function getUatStepsForStyle(guide: FeatureGuide, style: NetSuiteUiStyle = 'all'): string[] {
  if (style === 'all') {
    return guide.uatSteps;
  }

  const specific = style === 'classic'
    ? (guide.classicUatSteps ?? [])
    : style === 'redwood'
    ? (guide.redwoodUatSteps ?? [])
    : (guide.nextUatSteps ?? []);

  const common = guide.commonUatSteps ?? [];

  if (guide.commonUatSteps !== undefined || guide.classicUatSteps !== undefined || guide.redwoodUatSteps !== undefined || guide.nextUatSteps !== undefined) {
    return [...new Set(common), ...specific];
  }

  // Fallback: heuristic filtering if not explicitly segregated
  if (style === 'classic') {
    return guide.uatSteps.filter((s) => !s.toLowerCase().includes('[redwood]') && !s.toLowerCase().includes('[next]'));
  }
  if (style === 'redwood') {
    return guide.uatSteps.filter((s) => !s.toLowerCase().includes('[classic]') && !s.toLowerCase().includes('[next]'));
  }
  if (style === 'next') {
    return guide.uatSteps.filter((s) => !s.toLowerCase().includes('[classic]') && !s.toLowerCase().includes('[redwood]'));
  }

  return guide.uatSteps;
}

export function buildFeatureGuides(features: readonly RegisteredFeatureDefinition[], locale = 'en'): FeatureGuide[] {
  return features.map((f) => buildFeatureGuide(f, locale));
}
