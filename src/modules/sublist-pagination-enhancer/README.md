# Sublist Pagination Enhancer

Sublist Pagination Enhancer adds opt-in controls around recognized native `SELECT` pagination. It only selects an explicitly displayed native choice: it cannot load all rows when the native control offers no explicit **All/Tous** option. Automatic expansion additionally requires an explicit total and the configured cap. Classic, Redwood and Next declarations are not authenticated UAT evidence.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Certaines sous-listes NetSuite proposent une pagination native. Cette capacité varie par page et par contrôle. Une plage telle que `1 - 25`, une valeur interne `25`/`50`/`100`, ou une dernière borne telle que `301 - 308` ne prouve ni une taille de page sélectionnable ni une capacité **All**.

### Solution RaccoDeck
Le module `sublist-pagination-enhancer` apporte :
- **Expansion automatique conditionnelle** : sélectionne seulement l'option native **All/Tous** explicitement affichée, lorsque le total est explicitement affiché et reste sous `maxSafeLines`.
- **Tailles explicites distinctes** : reconnaît et affiche 25/50/100 uniquement lorsqu'elles sont des libellés de choix natifs, jamais à partir de leurs valeurs internes, d'une plage ou d'ordinaux de pages.
- **Navigation de plage native** : sans **All/Tous**, les boutons restent une navigation entre les plages proposées ; ils n'agrègent pas plusieurs requêtes et n'affichent pas de faux **All**.
- **Menus INPUT honnêtement limités** : un contrôle `INPUT` associé à la pagination est classé non pris en charge ; le module ne devine ni menu `SELECT`, ni SDK, ni transport réseau.
- **Nettoyage local** : les contrôles injectés sont libérés à la désactivation et les tables métier natives ne sont pas modifiées.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Sales / Operations** | Consultation de devis et commandes comportant 30 à 200 lignes | Vue d'ensemble immédiate sans cliquer 8 fois sur "Next" |
| **Accounting / Finance** | Rapprochement de factures et écritures de journal multi-lignes | Audit rapide des montants et comptes sans ruptures de page |
| **Admin / Consultant** | Contrôle des formulaires et sous-listes personnalisées | Confort de travail accru, `Ctrl+F` fonctionnel sur toutes les lignes |
| **Developer** | Recette de scripts et vérification de lignes créées par API | Accès instantané à l'ensemble du dataset sans pagination forcée |

---

## 3. Guide d'Utilisation & Workflow

1. **Activation du module** : Désactivé par défaut ; l'activer explicitement dans les options avec l'avertissement de risque d'écriture. Les choix déjà enregistrés sont conservés.
2. **Consultation automatique (conditionnelle)** :
   - Ouvrir une sous-liste avec un `SELECT` natif associé, une option **All/Tous** explicite et un total explicite dans la limite configurée.
   - Le module peut alors sélectionner cette option déjà offerte par NetSuite.
3. **Usage ad-hoc / direct** :
   - Utiliser **All** seulement lorsqu'il correspond à une option native affichée.
   - Sans **All**, utiliser les chevrons ou numéros de plages natives ; le module ne les transforme pas en lignes simultanées.
4. **Contrôles INPUT** :
   - Ils restent sans contrôle RaccoDeck tant qu'une association de menu et un transport de lecture réels ne sont pas démontrés.

L'observation des mutations passe par le bus partagé, avec abonnement propre et
nettoyage à la désactivation. Les reprises après clic sont bornées et regroupées ;
un changement natif au clavier actualise aussi les contrôles. Les champs ordinaires
contenant une option All ne suffisent pas à prouver une pagination.

---

## 4. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer vers une sous-liste attestée avec un `SELECT` de pagination natif.
2. Vérifier qu'une option affichée **All/Tous** et un total explicite sont présents avant toute attente d'expansion.
3. Vérifier que le contrôle ad-hoc reflète seulement ces choix natifs.
4. Sur un menu de plages, vérifier qu'il ne promet pas **All**.

### [Redwood] — Interface Moderne Oracle Redwood
1. Accéder à une cible Redwood attestée avec le même type de contrôle.
2. Vérifier que le bouton ad'hoc utilise les couleurs Redwood (`--oj-sp-color-text-primary`, fond subtil `#f5f4f2`, icône SVG Redwood).
3. Tester le clic et vérifier la réactivité sans déformation du tableau.

### [Next] — Interface SuiteExperience / Next
1. Ouvrir une fiche sous interface Next.
2. Vérifier la stabilité du module et l'absence d'erreurs en console.

### [Coexistence] — Compatibilité Inter-Modules
1. Activer simultanément `fixed-sublist-headers` et `sublist-line-numbers`.
2. Constater que les numéros de ligne s'affichent de 1 à N sur l'ensemble des lignes déployées.
3. Constater que l'en-tête figé (`sticky`) reste parfaitement aligné sans collision de z-index.

## Script Note range probe (provisional)

When the already enabled write-capable pagination feature encounters the exact
observed Script Note range profile, it may expose one manual experimental probe.
The probe delegates a single ArrowDown/Enter sequence to the captured native
range input after recording durable intent. It does not change page size, collect
multiple pages, restore a range, invoke Refresh, or establish that a synthetic
event is accepted by NetSuite. A visible label alone is not acknowledgement.

This narrow profile requires the actual Live Mode owner to report stopped and
the observed English Change Role header to remain current. Its public indicator
is a drift guard, not authenticated role-ID evidence; unknown headers refuse the
probe. The exact document, record URL, controls, filters, headers and original
note IDs are checked again around asynchronous audit/delegation and dispatch.
Acknowledgement needs the expected next range and wholly new unique note IDs,
including a shorter final tail. The ten-second wait is bounded and cleaned up.

Each mounted probe allows one recorded attempt. Success, timeout or blocking
retires its button; audit-completion failure leaves an explicit unresolved lock.
It neither retries an uncertain native action nor restores the initial range
automatically. Only an audit-persistence failure before any recorded intent may
be retried. Disabling the module releases only its owned UI and resources.

This feature remains provisional until installed authenticated UAT confirms the
native result. It must never be treated as evidence for more than 25 visible
rows or server persistence.
