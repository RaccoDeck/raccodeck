# Saved Search Exporter

### Capture DOM visible (0.4.198)

La capture locale retient les sections visibles reconnues par leur structure
(en-têtes, légende ou identité de table native), pas les mots trouvés dans les
valeurs. Les onglets masqués et décorations RaccoDeck sont exclus. Le nombre de
sections n'est pas un nombre de critères/colonnes API : cette capture reste
distincte de la définition sauvegardée lue via `N/search`, et ne reconstruit pas
les onglets invisibles. Les lecteurs génériques de tables restent inchangés.

### Limites de génération et qualification (0.4.197)

Le générateur conserve le type capturé comme chaîne (`inventoryitem`, par exemple),
sans inventer un membre de `search.Type`. Le marqueur natif de fonction `none`
est omis ; les fonctions réelles sont conservées. En SuiteScript 1.0, un tri
`NONE` ne produit aucun `setSort` ; en 2.1, `search.Sort.NONE` reste explicite.
Le code généré doit être relu avant utilisation : les contrôles locaux de syntaxe
et d'arguments ne prouvent pas son exécution dans un compte NetSuite. L'exporteur
n'exécute pas ces scripts ; le gabarit Move Account peut contenir une sauvegarde
à effectuer uniquement dans un workflow séparément autorisé.

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Les développeurs et administrateurs conçoivent fréquemment des recherches sauvegardées complexes dans l'interface native de NetSuite, puis doivent les reproduire manuellement en SuiteScript 2.1 (`search.create()`). Cette transcription manuelle des colonnes de résultats, des jointures et des filtres logiques (`AND` / `OR`, formules) est fastidieuse, sujette aux fautes de frappe et génère de nombreux allers-retours avec les journaux d'exécution.
- **Solution RaccoDeck** : *Saved Search Exporter* extrait instantanément la définition complète d'une recherche sauvegardée active (via `N/search.load` ou capture du DOM visible) et génère du code SuiteScript 2.1 propre, typé et modulaire, prêt à être copié ou téléchargé en fichier `.js`. Il capture également un instantané des critères et résultats sous forme de gabarit réutilisable sans aucune exécution côté serveur.
- **Architecture & Isolation** : Le module s'exécute dans un panneau de contrôle Virtual DOM monté dans le Command Center. Bien que le panneau lui-même soit isolé, la capture initiale des critères et colonnes dépend de la structure DOM de la page NetSuite hôte.

## 2. Personas Cibles
- **Développeur SuiteScript** : Génération immédiate de scripts SuiteScript 2.1 prêts pour Scheduled Scripts, Map/Reduce ou Suitelets.
- **Administrateur NetSuite** : Audit des critères complexes, extraction de gabarits de recherche et sauvegarde locale de définitions.
- **Consultant ERP / Migration** : Inventaire et comparaison des critères de recherche entre environnements (Sandbox vs Production).
- **Analyste & Contrôle de gestion** : Exportation de la structure et documentation des règles de calcul intégrées aux formules de recherche.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ View, Edit & Results | Fonctionne sur la page de définition, d'édition ou la vue des résultats |
| **Interfaces NetSuite** | ✅ Classic & Redwood | Inspecte les tables de filtres et colonnes adaptées au shell actif |
| **Command Center** | ✅ Totalement isolé | Rendu dans un ShadowRoot dédié ; ne modifie aucun champ natif |
| **Génération de script** | ✅ SuiteScript 2.1 | Syntaxe ES6 moderne avec modules standards `N/search` et `N/log` |

## 4. Guide d'Utilisation
- **Activation** : Activer *Saved Search Exporter* dans *Options > Modules > Saved Searches & Exports*.
- **Ouverture depuis NetSuite** :
  1. Se rendre sur une recherche sauvegardée (ex: `/app/common/search/savedsearch.nl?id=123`).
  2. Ouvrir le Command Center (`Ctrl+Maj+P` ou icône RaccoDeck) et sélectionner **Saved Search Exporter**.
- **Exploration & Export** :
  - **Onglet Code SuiteScript** : Affiche le code source généré automatiquement. Cliquer sur **Copy SuiteScript 2.1** ou **Download .js** pour enregistrer le fichier.
  - **Onglet Critères & Filtres** : Détaille les conditions appliquées avec les opérateurs, valeurs et formules associées.
  - **Onglet Gabarits (Templates)** : Permet d'enregistrer la structure de la recherche en gabarit local ou d'importer une définition existante (jusqu'à 30 gabarits sauvegardés en local sécurisé).

## 5. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Données de test anonymisées** : Utiliser une recherche de test sur les commandes clients (`customsearch_demo_orders`) ou les factures ouvertes en Sandbox.
- **Scénario UAT-01 : Checklist "For Dummies" par Style UI** :
  - `[Common]` Ouvrir la recherche sauvegardée de test dans NetSuite.
  - `[Common]` Lancer le Command Center et sélectionner "Saved Search Exporter".
  - `[Classic]` Sur l'interface Classic de NetSuite, vérifier que le panneau identifie correctement les onglets natifs `Criteria` et `Results` et capture les colonnes affichées dans la table HTML `#div__body`.
  - `[Redwood]` Sur l'interface Redwood d'Oracle, vérifier que le panneau s'ouvre sans masquer le bandeau de navigation global Redwood et extrait les libellés de critères stylisés Redwood.
  - `[Next]` Dans le contexte NextService / FSM Studio, vérifier que le panneau s'affiche correctement en superposition sans collision de `z-index` avec les tiroirs JET.
  - `[Command Center]` Vérifier que la sélection de l'onglet Code génère une syntaxe SuiteScript 2.1 valide avec `search.create({ type: '...', filters: [...], columns: [...] })`.
  - `[Command Center]` Cliquer sur "Copy SuiteScript 2.1" : vérifier qu'un toast de confirmation confirme la copie et coller dans un éditeur externe pour valider la complétude du code.
- **Scénario UAT-02 : Cas Limites & Formules (Edge Cases)** :
  - `[Common]` Tester sur une recherche contenant des formules complexes (`formulanumeric`, `formulatext`) : vérifier que les expressions SQL/Oracle sont fidèlement échappées dans le code JavaScript généré.
  - `[Common]` Tester sur une recherche avec jointures (`customer.salesrep`, `item.department`) : vérifier que les jointures `join: '...'` sont correctement déclarées sur les filtres et colonnes.
  - `[Common]` Sauvegarder un gabarit local sous le nom `Template Test A` : recharger la page et vérifier que le gabarit est conservé dans la liste locale.
- **Scénario UAT-03 : Cycle de Vie & Zero-Leakage** :
  - `[Common]` Fermer le panneau de l'exporteur : vérifier qu'aucun résidu de style ni élément orphelin ne persiste dans le DOM de la page hôte.
  - `[Common]` Désactiver le module dans les Options : vérifier que la commande est retirée du Command Center et que les gabarits stockés restent préservés pour une future réactivation.
- **Pass Criteria (Critères de succès)** :
  - Code SuiteScript 2.1 syntaxiquement irréprochable et prêt à l'exécution.
  - Sauvegarde locale d'un gabarit instantanée et sécurisée via les mutations de stockage du service central.
  - Zéro injection de script serveur et zéro altération des filtres de la recherche native NetSuite.
- **Fail Signals (Signaux d'échec)** :
  - Blocage de la page NetSuite ou gel du navigateur lors de l'analyse d'une recherche avec de nombreuses colonnes.
  - Génération de code SuiteScript tronqué ou avec des variables non définies.
  - Déclenchement d'une soumission intempestive du formulaire natif de recherche.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par les travaux pionniers de la communauté NetSuite sur l'export SuiteScript, notamment le script d'extraction de recherche de *Michal Kowalczyk* et l'utilitaire *NetSuite Search Export* de *burkybang*.
- **Gouvernance Clean-Room** : Réimplémentation moderne TypeScript sous licence MIT de RaccoDeck. Analyse de définition sécurisée sans recours à des bibliothèques externes non vérifiées.
