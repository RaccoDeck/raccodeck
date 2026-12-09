# Sublist Line Numbers

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans de nombreuses sous-listes de transactions ou d'enregistrements NetSuite (lignes d'articles d'une commande, lignes de dépenses, lignes de grand livre, contacts liés), aucun numéro de ligne séquentiel n'est affiché. Lorsqu'une sous-liste comporte plusieurs dizaines de lignes, il devient très difficile pour un comptable ou un gestionnaire de commandes de faire référence à une ligne précise lors d'un échange avec un collègue (ex: *« la ligne 34 pose problème »*) sans devoir compter manuellement chaque rangée à l'écran.
- **Solution RaccoDeck** : *Sublist Line Numbers* insère automatiquement une colonne d'en-tête numérotée `#` et des cellules séquentielles `1, 2, 3...` au début de chaque ligne de sous-liste reconnue. Il s'adapte dynamiquement lors de l'ajout ou de la suppression de lignes grâce à un MutationObserver et n'altère en aucun cas les données de l'enregistrement.

## 2. Personas Cibles
- **Finance & Comptabilité** : Réconciliation ligne à ligne sur les factures fournisseurs et écritures de journal volumineuses.
- **Power User / Opérations** : Traitement des commandes d'achat et bordereaux d'expédition à nombreuses lignes d'articles.
- **Consultant Fonctionnel / ERP** : Recette des formulaires de transactions et vérification de la concordance des sous-listes lors des migrations.
- **Développeur SuiteScript** : Rapprochement visuel avec l'index de ligne SuiteScript 2.1 (`sublist.getLineCount()`, `line: 0..N-1`).

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ View & Edit | Numérote les sous-listes en consultation et en saisie de transaction |
| **Interfaces NetSuite** | ✅ Redwood & Classic | Stylisé pour les grilles tabulaires Classic et les tables Redwood |
| **Types d'enregistrements** | ✅ Transactions & Listes | Compatible sous-listes Items, Expenses, Accounting, Relationships |
| **Contexte de Frame** | ✅ Top Frame & Iframes | Gère les tables dans les cadres Next et fenêtres intégrées |

## 4. Guide d'Utilisation
- **Activation & Fonctionnement Automatique** :
  - Activer dans *Options > Modules > Record Viewing*.
  - Ouvrir n'importe quelle transaction comportant une sous-liste (ex: commande client, facture fournisseur).
- **Affichage et Numérotation** :
  1. Une colonne discrète `#` apparaît comme première colonne de la grille de sous-liste.
  2. Chaque ligne est numérotée séquentiellement de `1` à `N`.
  3. Si la sous-liste dispose déjà d'une colonne de numéro native NetSuite, le module le détecte et n'ajoute pas de colonne en doublon.
  4. L'ajout, le déplacement ou le retrait de lignes reconnues réajuste les numéros affichés selon leur ordre dans la sous-liste. Les cellules de numéro existantes sont conservées ; seuls les textes devenus incorrects sont remplacés. Les valeurs, cellules et gestionnaires natifs ne sont pas réécrits.

### Portée de la réconciliation

La colonne décrit l'ordre des lignes reconnues dans le DOM, pas un identifiant
métier persistant ni une lecture des lignes masquées ou paginées. Les lignes de
saisie, d'édition et de total restent exclues, ainsi que les machines Saved
Search. Une colonne native ou marquée par Sublist Workbench conserve sa propriété
et ses valeurs, y compris à la désactivation de ce module.

Les régressions locales couvrent les ajouts en tête, déplacements et retraits via
le helper réel et le cycle de vie avec un véritable MutationObserver : Classic,
Classic embarqué dans Next et grille à rôles Redwood synthétique. Elles vérifient
aussi l'absence de mutation lors d'une passe inchangée, le nettoyage et la
conservation des références natives. Une fixture de badge avec la structure
Shadow DOM de Line ID Overlay vérifie que la renumérotation conserve les nœuds
et écouteurs ajoutés par un pair dans la cellule de numéro. Elle ne simule ni
le transport ni le cycle de vie complet du pair. Le retrait de la cellule
possédée à la désactivation conserve son comportement antérieur : un badge
imbriqué doit alors être réconcilié par son module propriétaire.
Ces fixtures ne prouvent pas ces mutations
dans un compte NetSuite ni le support d'une grille JET réelle.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser une commande client de démo avec au moins 5 articles en Sandbox.
- **Scénario UAT-01 : Numérotation d'une Sous-Liste d'Articles (Happy Path)** :
  1. Ouvrir une commande client comportant plusieurs lignes dans l'onglet *Items*.
  2. Vérifier que la colonne d'en-tête `#` apparaît en première position.
  3. Vérifier que les numéros s'échelonnent correctement de `1` à `5` sans saut ni doublon.
  4. Changer d'onglet de sous-liste (ex: passer sur *Billing* puis revenir sur *Items*) : vérifier que la numérotation persiste sans décalage.
- **Scénario UAT-02 : Ajout de ligne en mode Édition (Edge Cases)** :
  1. Passer la commande en mode modification (*Edit*).
  2. Ajouter une nouvelle ligne d'article dans la sous-liste :
     - Vérifier que la nouvelle ligne reçoit le numéro séquentiel suivant (ex: `6`).
     - Vérifier qu'aucun décalage de colonnes ne se produit sur les cellules adjacentes.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Revenir sur la page NetSuite sans recharger :
     - La colonne `#` et toutes les cellules de numéros de ligne sont immédiatement retirées du DOM.
     - La table retrouve exactement son agencement d'origine.
- **Pass Criteria (Critères de succès)** :
  - Numérotation séquentielle exacte sans duplication.
  - Zéro interférence avec la sélection ou la saisie dans les cellules de la sous-liste.
  - Nettoyage instantané à la désactivation.
- **Fail Signals (Signaux d'échec)** :
  - Décalage horizontal des en-têtes par rapport aux données du tableau.
  - Blocage de l'enregistrement de la sous-liste lors de la soumission de la transaction.
  - Boucle infinie d'observations de mutations entraînant un gel du navigateur.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par la fonctionnalité de numérotation de sous-listes issue de *SuiteAdvanced for NetSuite* (Adam Smith / burkybang), réimplémentée sur l'adaptateur de sous-listes clean-room de RaccoDeck.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome respectant les normes de non-altération des données métier et de nettoyage DOM strict.

### Admission différée et coexistence

La présence d'une colonne native ou Workbench empêche la création d'un second
en-tête, y compris lorsque l'en-tête arrive après la demande de montage. Les
tests de cycle de vie utilisent les vrais producteurs de numéros et vérifient
la conservation des cellules du pair. La géométrie et le nettoyage dans un compte
NetSuite restent à recevoir séparément sur le build livré.
