# Script ID Auditor

Comprehensive client-side customization inspector, script identifier harvester, and audit exporter for NetSuite pages.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, auditer les scripts et personnalisations déployés sur un formulaire ou une page applicative (scripts clients, User Events, champs personnalisés, sous-listes sur mesure, boutons d'action) impose traditionnellement d'ouvrir chaque écran de configuration un par un :
- Les identifiants techniques (`customscript_*`, `customdeploy_*`, `custbody_*`, `custcol_*`, `custrecord_*`) sont disséminés dans le DOM, les balises de script et les attributs de composants.
- Lors de migrations de bundle ou de déploiements SuiteCloud Development Framework (SDF), vérifier qu'aucun identifiant obsolète ou doublon ne subsiste s'avère fastidieux.
- NetSuite ne fournit aucun inventaire instantané des identifiants actifs sur la page courante.

### Solution RaccoDeck
Le module `script-id-auditor` fournit un panneau d'inspection en lecture seule dans le Workbench :
- **Extraction automatique des identifiants** : scanne le document actif et classe les identifiants détectés par préfixe canonique (`customscript`, `customdeploy`, `custbody`, `custcol`, `custrecord`, etc.).
- **Détection des doublons et récurrences** : identifie le nombre d'occurrences et la localisation précise de chaque référence dans la page.
- **Budgets d'exécution rigoureusement bornés** : analyse plafonnée à 20 000 éléments maximum avec troncature sécurisée pour éviter tout gel du navigateur.
- **Export multi-format instantané** : boutons de copie en un clic au format **JSON**, **Markdown** ou **CSV** pour intégration dans la documentation projet ou les tickets Jira.
- **Architecture Zero-Leakage & Respect z-index** : intégration dans le panneau Workbench, 0 requête réseau, 100% lecture seule.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Recensement des points d'accroche de scripts sur un formulaire complexe | Cartographie instantanée de tous les ID de personnalisations |
| **Admin** | Vérification de la nomenclature et des standards de nommage du compte | Détection rapide des identifiants non conformes |
| **Consultant** | Audit technique d'un compte client lors d'une phase de cadrage | Génération en 1 clic d'un inventaire documentaire exhaustif |
| **Finance** | Documentation des processus de validation et contrôles internes SOX | Traçabilité des scripts intervenant sur les transactions financières |
| **Power-User** | Compréhension des automatisations actives sur son écran de travail | Visibilité sur les déclencheurs sans accès aux menus administrateur |
| **Support** | Diagnostic des erreurs de script invoquant un identifiant inexistant | Localisation de la ligne DOM portant la référence incriminée |

---

## 3. Guide d'Utilisation & Workflow

1. **Ouverture du panneau** : sur n'importe quelle page NetSuite, ouvrir la palette de commandes (`Ctrl+Shift+P` ou `Cmd+Shift+P`), puis sélectionner **Script ID Auditor** (ou cliquer dans le Workbench).
2. **Scan automatique** : le panneau s'ouvre et analyse immédiatement le document actif.
3. **Exploration des résultats** :
   - Consulter la synthèse : nombre total d'identifiants uniques détectés et répartition par type de préfixe.
   - Parcourir les groupes d'identifiants (`Scripts`, `Deployments`, `Body Fields`, `Column Fields`, `Custom Records`).
   - Cliquer sur un identifiant pour inspecter son contexte d'apparition et sa balise source.
4. **Exportation des données** :
   - Cliquer sur *Copy JSON* pour exporter la structure complète avec métadonnées.
   - Cliquer sur *Copy Markdown* pour insérer un tableau récapitulatif dans un rapport.
   - Cliquer sur *Copy CSV* pour ouvrir l'inventaire dans un tableur.
5. **Fermeture** : fermer le panneau Workbench ou presser `Escape`.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Hôte Workbench** : rendu dans le conteneur du Workbench (`workbench.tsx`), orchestré par le cycle de vie du panneau d'inspection.
- **Budgets de ressources** :
  - **Requêtes réseau** : 0 requête réseau (analyse exclusivement locale sur le DOM existant).
  - **Budget CPU/DOM** : analyse limitée à 20 000 éléments max et 5 000 occurrences uniques retenues.
  - **Protection des données sensibles** : exclusion stricte des balises `<script>`, des champs de mot de passe et des éléments cachés.
  - **Nettoyage automatique** : à la fermeture du Workbench, tous les éléments du panneau sont démontés et les références mémoire libérées.
- **Conformité visuelle** : icônes vectorielles SVG Oracle Redwood (`clipboard`, `copy`, `script`, `close`), typographie système claire. Zéro émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer vers une commande client sous interface Classic : `/app/accounting/transactions/salesord.nl?id=...`.
2. Ouvrir le Workbench et sélectionner `Script ID Auditor`.
3. Vérifier que la liste affiche tous les champs personnalisés `custbody_*` présents sur le formulaire.
4. Vérifier que les polices et couleurs s'affichent correctement sans déborder de la zone du panneau.

### [Redwood] — Interface Moderne Oracle Redwood
1. Ouvrir le panneau d'audit sous une session avec le thème Redwood activé.
2. Constater l'alignement sur les standards Redwood : badges bleus doux `#e0f2fe` pour les préfixes, bordures fines `#cbd5e1`, boutons d'export vectoriels.
3. Vérifier que le survol des boutons affiche les info-bulles Redwood natives.

### [Next] — Interface SuiteExperience / Next
1. Ouvrir le panneau sur un écran de transaction ou de rapport Next.
2. Vérifier que le panneau Workbench s'affiche avec son z-index maîtrisé (< 99) sans masquer la barre d'onglets principale de NetSuite.
3. Vérifier que le redimensionnement de la fenêtre ajuste automatiquement la largeur des colonnes du tableau.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Lancer l'outil depuis la palette de raccourcis.
2. Vérifier que le résumé d'audit comptabilise précisément les types détectés.
3. Cliquer sur `Copy Markdown` : coller le résultat dans un éditeur de texte et vérifier la présence des en-têtes de colonnes (`Prefix`, `Identifier`, `Occurrences`, `Context`).

### [Common] — Essais Fonctionnels Transversaux
1. **Validation de l'absence d'identifiants** : ouvrir l'outil sur une page sans personnalisation (ex: page d'accueil vierge) : vérifier le message explicite *"No customization IDs detected"*.
2. **Export sans fuite** : vérifier que les données exportées ne contiennent aucun mot de passe ou valeur de champ confidentielle.
3. **Nettoyage complet** : fermer le panneau : vérifier l'absence d'observateurs actifs ou de fuite mémoire résiduelle.
