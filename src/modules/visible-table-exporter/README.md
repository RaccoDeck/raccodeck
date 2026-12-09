# Visible Table Exporter

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans NetSuite, de nombreuses tables de données utiles ne disposent d'aucun bouton d'export natif (sous-listes personnalisées, journaux d'audit système, historiques de transactions, tables de reporting ad hoc). Les utilisateurs se retrouvent contraints de copier-coller manuellement le contenu dans un tableur, ce qui brise le formatage des colonnes, fusionne des cellules de manière incohérente et fait perdre un temps précieux.
- **Solution RaccoDeck** : *Visible Table Exporter* scanne instantanément toutes les tables HTML visibles et reconnues sur la page NetSuite courante et propose une palette complète d'exports locaux fiables : OpenXML `.xlsx` natif, `.csv`, `.json`, tableau Markdown ou copie rapide optimisée pour Google Sheets.
- **Architecture & Isolation** : Le module s'exécute dans un panneau de contrôle Virtual DOM monté dans le Command Center. La capture des lignes est purement locale et bornée, neutralisant les formules de tableurs hostiles sans jamais requêter de page serveur supplémentaire.

## 2. Personas Cibles
- **Contrôleur de Gestion & Finance** : Export propre de sous-listes comptables et tableaux d'amortissement directement vers Excel (`.xlsx`).
- **Consultant ERP / Fonctionnel** : Extraction immédiate de tables de configuration ou de listes de valeurs pour la documentation projet.
- **Administrateur NetSuite** : Sauvegarde rapide de grilles de résultats de diagnostics et d'historiques de modifications.
- **Développeur SuiteScript** : Export de structures de tables au format JSON pour alimenter des jeux de données de tests unitaires.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Types de tables** | ✅ Sous-listes, listes & rapports | Détecte les balises `table` NetSuite standards et personnalisées |
| **Interfaces NetSuite** | ✅ Classic, Redwood & Next | Reconnaît les structures tabulaires Classic, Redwood et grilles JET |
| **Formats d'export** | ✅ XLSX, CSV, JSON, Markdown, Sheets | Production locale stricte sans upload vers des services tiers |
| **Sécurité des formules** | ✅ Neutralisation active | Caviardage des préfixes hostiles (`=`, `+`, `-`, `@`) dans chaque cellule |

## 4. Guide d'Utilisation
- **Activation** : Activer *Visible Table Exporter* dans *Options > Modules > Saved Searches & Exports*.
- **Ouverture depuis NetSuite** :
  1. Se positionner sur une page contenant une ou plusieurs tables (ex: fiche commande avec sous-liste d'articles ou vue de liste).
  2. Ouvrir le Command Center (`Ctrl+Maj+P`) et sélectionner **Visible Table Exporter**.
- **Sélection et Export** :
  - Le panneau liste toutes les tables identifiées avec leur nom, le nombre de colonnes et de lignes détectées.
  - Cliquer sur une table pour afficher un aperçu des 10 premières lignes.
  - **Export Tout / Sélectionné** : Télécharger en `.xlsx` ou copier en Markdown/JSON.
  - **Action Google Sheets** : Copie les données tabulaires dans le presse-papiers et ouvre un classeur vierge dans un nouvel onglet pour un collage immédiat (`Ctrl+V`).
  - **Copier le tableau** : Chaque tableau capturé possède une action qui écrit le TSV (`text/plain`) et le tableau HTML (`text/html`) dans un seul élément du presse-papiers. Les cellules HTML sont échappées et les préfixes de formule sont neutralisés dans les deux formats. Les tabulations, retours à la ligne et guillemets sont protégés dans le TSV. Si la copie riche manque ou échoue, un message invite à utiliser la copie CSV existante ; aucun succès ni repli automatique n'est annoncé.

Les feuilles de données XLSX figent la première ligne et ajoutent un filtre sur la plage réellement écrite. Les largeurs utilisent la plus longue ligne de texte Unicode, avec une marge de deux caractères et des bornes de 10 à 60 caractères. Ce calcul est une approximation, pas l'AutoFit dépendant des polices d'Excel. La feuille finale de métadonnées ne reçoit ni volet figé, ni filtre, ni largeurs calculées. Les cellules restent du texte OpenXML, sans inférence de dates/nombres ni formules.

Les actions de copie partagent une réservation par document propriétaire avec Search Result Exporter et l'aide Google Sheets. Un délai de cinq secondes ou la fermeture/actualisation du panneau arrête l'attente visuelle, mais ne libère pas une écriture native encore en cours. La résolution effective permet une nouvelle action explicite sans annoncer de succès tardif. Aucun de ces formats n'élargit la capture ni ne charge de lignes supplémentaires. Les tests de ZIP/XML et de presse-papiers simulé ne qualifient pas le rendu ou le collage dans Excel, Word ou Google Sheets.

## 5. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Données de test anonymisées** : Utiliser une commande client de démo avec au moins 3 lignes d'articles ou la liste des clients en Sandbox.
- **Scénario UAT-01 : Checklist "For Dummies" par Style UI** :
  - `[Common]` Ouvrir la page de test contenant une table dans NetSuite.
  - `[Common]` Lancer le Command Center et ouvrir "Visible Table Exporter".
  - `[Classic]` Sur l'interface Classic, vérifier que les sous-listes d'onglets (ex: `#item_splits`, `#line_splits`) sont détectées et isolées en tables distinctes.
  - `[Redwood]` Sur l'interface Redwood, vérifier que les en-têtes stylisés Redwood conservent leurs noms de colonnes réels sans caractère parasite.
  - `[Next]` Dans le contexte NextService / FSM Studio, vérifier que les tables affichées dans les composants JET sont correctement scannées et dénombrées.
  - `[Command Center]` Sélectionner la table des articles et cliquer sur "Download XLSX" : ouvrir le fichier téléchargé et vérifier l'intégrité des lignes et colonnes.
  - `[Command Center]` Cliquer sur "Copy Markdown" : coller dans un éditeur pour vérifier que le formatage GitHub Flavored Markdown est valide.
- **Scénario UAT-02 : Cas Limites & Neutralisation (Edge Cases)** :
  - `[Common]` Tester sur une table avec des descriptions contenant des caractères spéciaux (`"`, `;`, saut de ligne, formule `=SUM(1,2)`) : vérifier que le fichier XLSX ou CSV neutralise la formule sans altérer la lisibilité.
  - `[Common]` Tester sur une table avec des colonnes masquées : vérifier que seules les données visibles sont retenues.
- **Scénario UAT-03 : Cycle de Vie & Zero-Leakage** :
  - `[Common]` Fermer le panneau de l'exporteur : vérifier qu'aucun artefact de surbrillance ne reste accroché aux tables d'origine.
  - `[Common]` Désactiver le module dans les Options de RaccoDeck.
- **Pass Criteria (Critères de succès)** :
  - Reconnaissance fidèle des colonnes et des valeurs textuelles visibles.
  - Fichier Excel `.xlsx` valide ouvrable sans avertissement de corruption.
  - Zéro modification du DOM des tables hôtes.
- **Fail Signals (Signaux d'échec)** :
  - Décalage de colonnes dans l'export généré.
  - Blocage du défilement natif de la page lors de la capture.
  - Téléchargement déclenché sans action utilisateur explicite.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par les utilitaires classiques de scraping tabulaire de l'écosystème open-source NetSuite et les besoins quotidiens d'analyse financière.
- **Gouvernance Clean-Room** : Réécriture TypeScript autonome avec moteur de génération OpenXML / CSV sécurisé intégré à RaccoDeck.
