# SuiteQL Scratchpad Readonly

Interactive read-only SuiteQL query console and analytical scratchpad for NetSuite.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, interroger la base de données via SuiteQL (moteur SQL basé sur Oracle) requiert habituellement de déployer un script Suitelet dédié ou d'exécuter des requêtes à l'aveugle depuis la console développeur du navigateur :
- Il n'existe pas de console native accessible en direct depuis l'interface utilisateur pour tester rapidement des requêtes ad-hoc.
- Le risque d'exécuter par mégarde des requêtes de mise à jour ou de modification de données inquiète les administrateurs soucieux de la sécurité du compte.
- Les résultats retournés sous forme de tableaux bruts sont difficiles à filtrer, trier ou exporter vers Excel/CSV.

### Solution RaccoDeck
Le module `suiteql-scratchpad-readonly` intègre un terminal d'exécution SuiteQL sécurisé et réactif :
- **Exécution 100% Lecture Seule (Read-Only)** : analyse syntaxique pré-exécution interdisant formellement toute clause mutative (`INSERT`, `UPDATE`, `DELETE`, `MERGE`, `DROP`, `ALTER`).
- **Tableau de résultats interactif** : affichage tabulaire haute performance avec tri par colonne, pagination, et recherche textuelle rapide.
- **Exportation multi-format** : téléchargement en 1 clic au format **CSV**, **TSV** ou classeur **Excel (XLSX)** prêt à l'analyse.
- **Historique & Favoris (Snippets)** : sauvegarde locale des requêtes fréquentes et des modèles de requêtes sans dépendance serveur.
- **Architecture Zero-Leakage & Respect z-index** : composant Workbench isolé sous z-index < 99, 100% SVG Oracle Redwood, libération intégrale des écouteurs au démontage.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Prototypage et validation de requêtes SQL avant intégration dans les scripts | Réduction de 80% du temps de mise au point des requêtes SuiteScript |
| **Admin** | Contrôle ponctuel des données brutes lors de diagnostics de configuration | Accès instantané aux tables sans nécessiter de droits de scripting |
| **Consultant** | Rapprochement de données et validation de volumétrie lors d'audits | Exportation immédiate des résultats pour analyse hors ligne |
| **Finance** | Extraction de pistes d'audit et vérification des soldes de transactions | Autonomie totale avec garantie d'intégrité en lecture seule |
| **Power-User** | Consultation de listes personnalisées non disponibles dans les recherches | Visualisation simplifiée et tri rapide des colonnes |
| **Support** | Résolution rapide de tickets en vérifiant l'état réel des tables en base | Réponse immédiate sans impact sur les performances de production |

---

## 3. Guide d'Utilisation & Workflow

1. **Ouverture de la console** : ouvrir la palette de commandes (`Ctrl+Shift+P`), puis sélectionner **SuiteQL Scratchpad** (ou ouvrir le Workbench).
2. **Saisie d'une requête** :
   - Taper une requête SuiteQL (ex: `SELECT id, tranid, entity, total FROM transaction WHERE type = 'CustInvc' FETCH FIRST 50 ROWS ONLY`).
   - Ou choisir une requête dans la bibliothèque de snippets intégrée.
3. **Exécution** : cliquer sur le bouton Redwood `Run Query` ou utiliser le raccourci `Ctrl+Enter`.
4. **Exploration des données** :
   - Parcourir les lignes dans le tableau de résultats interactif.
   - Utiliser la zone de recherche rapide pour filtrer les lignes affichées.
5. **Exportation** : cliquer sur le bouton de téléchargement pour exporter en **CSV** ou **Excel (XLSX)**.
6. **Fermeture** : fermer le panneau Workbench ou appuyer sur `Escape`.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Hôte Workbench** : monté dans le conteneur du Workbench avec gestionnaire d'événements scoped.
- **Budgets de ressources** :
  - **Sécurité d'exécution** : filtre strict `isReadOnlySuiteQl` rejetant toute commande DDL/DML.
  - **Budget réseau** : appels asynchrones bornés via le pont de page (`runReadOnlySuiteQl`), avec annulation sur démontage.
  - **Nettoyage automatique** : à la fermeture du Workbench, la table de résultats est démontée et les écouteurs d'événements sont détachés.
- **Conformité visuelle** : 100% SVG Redwood (`terminal`, `play`, `download`, `copy`, `close`). Zéro émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer sur une page NetSuite sous interface Classic.
2. Ouvrir le Workbench et sélectionner `SuiteQL Scratchpad`.
3. Saisir `SELECT id, entityid FROM customer FETCH FIRST 10 ROWS ONLY` et exécuter : vérifier que le tableau de résultats s'affiche avec des bordures nettes et une typographie système claire.

### [Redwood] — Interface Moderne Oracle Redwood
1. Ouvrir le scratchpad sous environnement Redwood.
2. Vérifier que les boutons d'action (`Run`, `Export CSV`, `Snippets`) utilisent la palette Redwood avec pastilles de statut douces et icônes vectorielles.
3. Vérifier que la sélection d'une ligne du tableau active le style de surbrillance Redwood.

### [Next] — Interface SuiteExperience / Next
1. Ouvrir le panneau sur un écran Next.
2. Vérifier que le panneau ne déborde pas de la zone d'affichage et conserve son z-index maîtrisé (< 99).
3. Presser `Escape` pour vérifier la fermeture propre du volet.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Taper une commande interdite volontaire : `DELETE FROM customrecord_test`.
2. Cliquer sur `Run` : vérifier le blocage immédiat avec le message de sécurité *"Mutation queries are blocked in read-only mode"*.
3. Tester l'export CSV : vérifier que le fichier généré contient les en-têtes de colonnes exacts.

### [Common] — Essais Fonctionnels Transversaux
1. **Validation de l'historique** : exécuter plusieurs requêtes successives et vérifier qu'elles sont enregistrées dans l'onglet Historique.
2. **Zero-Leakage** : fermer le Workbench : s'assurer qu'aucun processus fantôme ou timer de rafraîchissement ne reste actif.
