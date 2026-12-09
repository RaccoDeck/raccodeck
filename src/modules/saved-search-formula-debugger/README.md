# Saved Search Formula Debugger

Politique d'activation (2026-10-01) : risque `write`, désactivé par défaut. Apply modifie un brouillon natif et émet ses événements même sans Save. Les choix explicites conservés restent inchangés ; une nouvelle activation demande un acquittement.

Analyze, format, and validate NetSuite formula syntax with parentheses matching, quote balancing, and Oracle SQL function validation.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans les recherches enregistrées NetSuite (*Saved Searches* sur `/app/common/search/search.nl`), la création de colonnes ou critères calculés repose sur le moteur de formules SQL Oracle (`Formula (Text)`, `Formula (Numeric)`, `Formula (Date)`). C'est l'un des aspects les plus puissants mais aussi les plus frustrants de l'outil :
- La moindre parenthèse manquante `)`, quote non fermée `'`, accolade incomplète `{champ` ou mot-clé `END` absent dans un bloc `CASE WHEN` provoque la redoutée erreur *"ERROR: Invalid Expression"*.
- NetSuite ne fournit aucune indication sur l'emplacement ou la nature exacte de l'erreur dans la formule.
- Les formules complexes de reporting financier et d'attribution commerciale deviennent rapidement illisibles sans sauts de ligne ni indentation structurée.

### Solution RaccoDeck
Le module `saved-search-formula-debugger` injecte un assistant d'analyse syntaxique en temps réel :
- **Validation syntaxique instantanée** : vérifie l'appariement des parenthèses, l'équilibre des guillemets simples et la clôture des accolades de champs `{field}`.
- **Contrôleur de blocs conditionnels** : vérifie la stricte concordance entre `CASE`, `WHEN`, `THEN`, `ELSE` et `END`.
- **Indenteur & Formateur automatique** : réagence les blocs conditionnels complexes sur plusieurs lignes indentées pour une lisibilité parfaite.
- **Détection des fonctions Oracle** : recense les fonctions standard utilisées (`NVL`, `DECODE`, `TO_CHAR`, `SUBSTR`, `ROUND`, etc.) et prévient contre les pièges courants (concaténation de valeurs nulles).
- **Application explicite au brouillon** : remplace le texte d'un contrôle Formula natif unique après enregistrement durable de l'intention d'audit, sans Save ni soumission métier. L'analyse syntaxique locale n'est pas une validation Oracle ou une qualification live.
- **Zero-Leakage & Respect z-index** : volet modal confiné à un z-index de 87 (< 99), 100% SVG Oracle Redwood, nettoyage intégral sur touche `Escape` ou à la fermeture.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Conception de formules conditionnelles avancées avec fonctions analytiques | Détection en temps réel des erreurs d'inattention avant exécution |
| **Admin** | Débogage des alertes de recherches signalées en erreur par les utilisateurs | Localisation immédiate de la parenthèse ou du mot-clé manquant |
| **Consultant** | Mise en place de calculs de commissions ou de remises étagées | Formatage lisible et partage des modèles types |
| **Finance** | Création de colonnes de regroupement comptable (Trimestres, devises) | Autonomie totale sans risque de blocage des états financiers |
| **Power-User** | Personnalisation des vues de listes quotidiennes | Saisie guidée avec détection des fautes de frappe |
| **Support** | Dépannage rapide des requêtes de support interne sur les Saved Searches | Résolution en moins de 30 secondes des expressions invalides |

---

## 3. Guide d'Utilisation & Workflow

1. **Ouverture d'une recherche** : naviguer sur une recherche enregistrée NetSuite existante ou nouvelle (`/app/common/search/search.nl`).
2. **Lancement du débogueur** : cliquer sur le bouton flottant Redwood `Debug Formula` (icône vectorielle SVG `function`).
3. **Saisie ou récupération automatique** :
   - Si un contrôle Formula natif éligible unique est identifié, son contenu exact, y compris vide, est pré-rempli dans l'éditeur.
   - Dans Results Classic, activer la cellule Formula avant d'ouvrir le débogueur. Le champ partagé `rfformula` est reconnu seulement lorsqu'il est monté dans sa machine et appartient au formulaire Results ; son formulaire et sa cellule doivent rester identiques pendant l'application et la finalisation de l'audit.
   - Il est également possible de tester des modèles pré-configurés (*CASE Statement*, *NVL Math*, *TO_CHAR Date*).
4. **Analyse en direct** :
   - Observer le bandeau de statut vert (*Valid Formula Syntax*) ou rouge (*Syntax Error Detected*).
   - Consulter la liste détaillée des anomalies détectées (ex: *"Missing 1 closing parenthesis"* ou *"Mismatched CASE/END"*).
   - Vérifier les pastilles bleues des champs référencés (ex: `{status}`, `{amount}`).
5. **Formatage et Application** :
   - Cliquer sur `Format Formula` pour aérer et indenter le code.
   - `Apply to Field` remplace seulement le brouillon natif capturé. Sans cible unique, cette action est indisponible avec une explication ; formatage et copie restent accessibles.
   - Une valeur native modifiée depuis l'ouverture impose de revoir le brouillon et de rouvrir le débogueur. Une opération en attente bloque les doublons et préserve les nouvelles saisies de l'éditeur.
6. **Fermeture** : presser la touche `Escape` ou cliquer sur l'icône de fermeture `Close`.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Bouton déclencheur** : injecté dans le document cible de l'adaptateur avec l'ID `nsp-formula-debugger-btn` ; son instance possède son nettoyage.
- **Panneau modal** : monté sous une lease du gestionnaire d'overlays et une session du document d'ouverture. Fermeture, ancienne scope et callbacks périmés préservent les autres surfaces et les nouvelles instances ; Escape suit la politique partagée, sans intercepteur global du module.
- **Copie et application** : copie du texte capturé via le clipboard du document d'ouverture, attente bornée et retour accessible après confirmation ; timers annulés au démontage. Apply conserve le contrôle natif, sa valeur et son identité, le rôle observé, l'URL, la révision de l'éditeur et la session d'activation. Après chaque attente d'audit ou de lecture des préférences, ces preuves sont revérifiées ; les événements natifs réentrants sont revérifiés avant l'événement suivant. Fermeture, désactivation, navigation et remplacement d'iframe interdisent toute mutation suivante.
- **Audit de remplacement** : opération distincte `formulaDraftReplace`, séparée de l'insertion au curseur `formulaDraftInsert`. L'audit conserve des hashes avant/après et l'identité du champ, jamais le texte des formules. Le refus de stocker l'intention empêche l'application. Les effets natifs partiels et une finalisation d'audit indisponible sont signalés distinctement ; aucune annulation ou restauration de la valeur n'est inventée. Une finalisation en attente interdit un autre Apply dans le même panneau.
- **Ciblage borné** : pages Search/custom-field reconnues, maximum 1 000 contrôles examinés et 100 000 caractères par brouillon. Seuls les identifiants natifs Formula reconnus, connectés, visibles, modifiables et hors UI RaccoDeck sont éligibles. Les champs inconnus/ambigus, les pages d'accueil et les documents inaccessibles ne sont pas des cibles d'application.
- **Preuves** : tests et fixtures synthétiques uniquement ; **non qualifié live**. Les identifiants natifs et comportements NetSuite supplémentaires restent à qualifier avant d'élargir cette frontière.
- **Budgets de ressources** :
  - **Requêtes réseau** : 0 requête réseau (analyseur lexical et formateur 100% exécutés en local).
  - **Budget DOM** : Moins de 25 nœuds DOM légers, supprimés intégralement au démontage.
  - **Sécurité d'application** : l'écriture dans le champ déclenche les événements natifs `input` et `change` sans jamais invoquer `Save`.
- **Conformité visuelle** : 100% d'icônes SVG vectorielles Oracle Redwood (`function`, `sparkles`, `check`, `warning`, `copy`, `close`). Zéro émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer vers `/app/common/search/search.nl?searchtype=Transaction` sous interface Classic.
2. Constater la présence du bouton `Debug Formula` en bas à droite de l'écran avec son icône SVG `function`.
3. Cliquer sur le bouton : vérifier que la modale s'ouvre proprement sans masquer la barre d'onglets supérieure.
4. Saisir une parenthèse orpheline `NVL({amount}, 0` : constater le message d'erreur rouge immédiat : *"Missing 1 closing parenthesis"*.

### [Redwood] — Interface Moderne Oracle Redwood
1. Accéder à l'éditeur de recherche sous interface Redwood.
2. Ouvrir le débogueur : constater l'harmonie des boutons Redwood (`Format Formula`, `Apply to Field`, `Copy Formula`), des pastilles de diagnostic et de l'indicateur de validation.
3. Tester le clic sur `Copy Formula` : observer la notification temporaire *"Copied!"*.

### [Next] — Interface SuiteExperience / Next
1. Ouvrir l'outil sous le portail Next.
2. Vérifier que la position de la modale s'adapte à la largeur de fenêtre disponible sans être rognée.
3. Presser la touche `Escape` : vérifier la fermeture instantanée du volet.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Charger le preset *CASE Statement*.
2. Vérifier que la liste *Referenced Fields* extrait automatiquement `{status}` et `{amount}`.
3. Cliquer sur `Format Formula` : vérifier que le bloc `CASE` est mis en page sur plusieurs lignes indentées.

### [Common] — Essais Fonctionnels Transversaux
1. **Validation de guillemets non équilibrés** : taper `'Facture non soldée` sans guillemet fermant : vérifier l'erreur *"Unbalanced single quote"*.
2. **Validation CASE / END manquant** : taper `CASE WHEN 1=1 THEN 2` sans `END` : vérifier l'erreur *"Mismatched CASE/END"*.
3. **Zero-Leakage** : désactiver le module dans les options : vérifier la disparition complète du bouton et de la modale sans orphelin DOM résiduel.
