# Workflow Field Finder

Deep search engine, action inspector, and transition mapper for NetSuite SuiteFlow workflows.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, comprendre la logique d'un workflow complexe (*SuiteFlow* sur `/app/common/workflow/setup/workflow.nl`) oblige à cliquer manuellement sur chaque état (*State*), chaque action (*Action*) et chaque transition pour retrouver quel champ est modifié ou testé en condition :
- Les workflows volumineux comportant des dizaines d'états deviennent de véritables boîtes noires impossibles à auditer rapidement.
- Trouver où un champ spécifique (ex: `custbody_approval_status`) est mis à jour nécessite des dizaines de clics fastidieux.
- NetSuite ne fournit aucun outil de recherche plein texte à travers l'ensemble des états et actions d'un workflow.

### Solution RaccoDeck
Le module `workflow-field-finder` injecte un explorateur de workflow et moteur de recherche transverse :
- **Recherche plein texte globale** : indexe instantanément l'intégralité des états, transitions, actions, conditions et contextes du workflow actif.
- **Cartographie des flux d'états** : visualise les transitions entre états avec les conditions d'exécution associées.
- **Export documentaire JSON** : copie complète de la structure du workflow pour documentation ou audit.
- **Interface Redwood native** : bouton déclencheur et modale plein écran isolée (`z-index: 86 < 99`), 100% SVG vectoriel Oracle Redwood (icône `close` native sans caractère texte générique).
- **Zero-Leakage** : fermeture propre sur touche `Escape`, annulation des requêtes en vol et nettoyage complet à la désactivation.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Débogage des conflits entre workflows et scripts User Event | Détection immédiate de l'état exact modifiant une valeur |
| **Admin** | Audit des règles d'approbation et des verrous de champs | Recherche globale en moins de 5 secondes |
| **Consultant** | Analyse des personnalisations SuiteFlow lors d'une reprise de projet | Compréhension vulgarisée de l'ensemble du cycle de vie du workflow |
| **Finance** | Vérification des conditions de validation des factures et bons d'achat | Traçabilité des circuits de signature |
| **Power-User** | Compréhension des raisons du blocage d'un statut de commande | Visibilité sur les critères requis pour franchir une étape |
| **Support** | Diagnostic des messages d'erreur générés par une action de workflow | Localisation immédiate de l'action en échec |

---

## 3. Guide d'Utilisation & Workflow

1. **Ouverture d'un workflow** : ouvrir un workflow en mode édition ou consultation sous NetSuite (`Personnalisation > Workflow > Workflows`).
2. **Lancement de l'explorateur** : cliquer sur le bouton Redwood `Workflow Explorer` dans la barre d'outils native.
3. **Recherche en direct** :
   - Saisir un nom de champ, d'état, de condition ou d'action dans le champ de recherche.
   - Les cartes de résultats s'affichent instantanément avec mise en surbrillance des termes trouvés.
4. **Inspection détaillée** :
   - Cliquer sur une carte pour voir les détails complets (ID interne, type d'action, formule de condition).
   - Cliquer sur le lien de détail pour ouvrir directement l'état dans NetSuite.
5. **Exportation** : cliquer sur *Copy JSON* pour exporter l'inventaire complet du workflow.
6. **Fermeture** : presser la touche `Escape` ou cliquer sur l'icône de fermeture `Close`.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Hôte Overlay** : alloué via `claimOverlay` dans la couche d'inspection de workflow avec bail d'exclusion.
- **Budgets de ressources** :
  - **Requêtes réseau** : appels de structure asynchrones plafonnés avec timeout de sécurité à 15 secondes.
  - **Budget mémoire** : plafonnement à 2 500 éléments indexés et 400 cartes affichées simultanément.
  - **Nettoyage automatique** : à la fermeture de la modale ou désactivation du module, tous les écouteurs d'événements et éléments DOM sont supprimés.
- **Conformité visuelle** : 100% SVG Redwood (`workflow`, `search`, `copy`, `close`). Élimination de tout caractère texte générique.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer vers un workflow sous interface Classic : `/app/common/workflow/setup/workflow.nl?id=123`.
2. Cliquer sur le bouton `Workflow Explorer` : vérifier que la modale s'ouvre proprement au centre de l'écran avec une typographie nette.

### [Redwood] — Interface Moderne Oracle Redwood
1. Accéder au workflow sous thème Redwood.
2. Vérifier que la modale et la barre de recherche respectent le design Redwood avec coins arrondis, pastilles de type douces et icônes vectorielles.
3. Vérifier que le bouton de fermeture utilise l'icône SVG Redwood `close`.

### [Next] — Interface SuiteExperience / Next
1. Ouvrir l'outil sous le portail Next.
2. Vérifier que le défilement de la liste de cartes est fluide et sans décalage.
3. Presser `Escape` : vérifier la fermeture immédiate de la modale.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Tester la recherche par ID de champ : taper un identifiant : constater que seules les cartes concernées apparaissent.
2. Cliquer sur `Copy JSON` : vérifier que le JSON est valide et prêt à coller.

### [Common] — Essais Fonctionnels Transversaux
1. **Validation d'un terme inexistant** : chercher une chaîne aléatoire : vérifier le message explicite *"No matching workflow items found"*.
2. **Zero-Leakage** : fermer la modale : s'assurer qu'aucun processus orphelin ne subsiste en tâche de fond.
