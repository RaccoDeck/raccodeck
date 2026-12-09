# Customization Dependency Map

Interactive dependency explorer and impact analysis tree for NetSuite customizations, fields, and records.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, modifier ou supprimer un champ personnalisé, une liste de choix ou un type d'enregistrement personnalisé (*Custom Record Type*) comporte un risque majeur d'effet de bord :
- Le bouton natif d'affichage des dépendances est lent, éclaté sur plusieurs écrans et ne propose pas d'arborescence graphique navigable.
- Un administrateur peut supprimer un champ sans réaliser qu'il est utilisé comme critère dans une recherche critique de facturation ou dans un script User Event bloquant.
- L'absence d'analyse d'impact centralisée ralentit les projets de maintenance et les montées de version.

### Solution RaccoDeck
Le module `customization-dependency-map` fournit un explorateur visuel d'arborescence des dépendances :
- **Cartographie hiérarchique instantanée** : affiche sous forme d'arborescence interactive tous les objets liés à la personnalisation sélectionnée (recherches, scripts, workflows, formulaires).
- **Indicateurs de criticité** : balises visuelles différenciant les dépendances en lecture de celles qui bloquent les processus métier clés.
- **Export documentaire d'impact** : génération en 1 clic d'un rapport de dépendances au format Markdown ou JSON pour inclusion dans les demandes de changement (RFC).
- **Zero-Leakage & Respect z-index** : intégration dans le panneau Workbench (`z-index: 85 < 99`), 100% SVG Oracle Redwood, libération intégrale des écouteurs au démontage.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Analyse d'impact avant refactorisation d'un script ou d'un champ personnalisé | Prévention des régressions et identification immédiate des dépendances |
| **Admin** | Nettoyage des anciennes personnalisations et des champs orphelins | Vérification de sécurité garantie avant toute suppression de champ |
| **Consultant** | Documentation de l'architecture technique d'un compte client | Génération accélérée des dossiers de paramétrage |
| **Finance** | Audit de conformité des flux impactant les fiches clients et transactions | Traçabilité des dépendances réglementaires |
| **Power-User** | Compréhension des liens entre formulaires et listes personnalisées | Autonomie accrue lors de la demande de nouvelles fonctionnalités |
| **Support** | Diagnostic des erreurs de verrouillage d'enregistrements | Détection des scripts concurrents liés au même enregistrement |

---

## 3. Guide d'Utilisation & Workflow

1. **Accès au module** : ouvrir une fiche de champ personnalisé (ex: `/app/common/custom/custfield.nl?id=...`) ou lancer **Customization Dependency Map** depuis le Workbench.
2. **Chargement de l'arborescence** : cliquer sur le bouton Redwood `Map Dependencies`.
3. **Exploration des nœuds** :
   - Déplier les branches de l'arbre pour visualiser les recherches enregistrées utilisatrices.
   - Inspecter les scripts et workflows attachés au champ.
4. **Exportation de l'analyse** :
   - Cliquer sur *Copy JSON* pour exporter les dépendances brutes.
   - Cliquer sur *Copy Markdown* pour insérer le tableau de dépendances dans un ticket Jira.
5. **Fermeture** : fermer le panneau ou appuyer sur `Escape`.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Hôte Workbench** : rendu dans le volet latéral avec allocation d'un conteneur dédié.
- **Budgets de ressources** :
  - **Requêtes réseau** : bornées aux seuls appels de métadonnées du document actif.
  - **Budget DOM** : Arborescence virtuelle avec nœuds pliables, évitant l'instanciation de milliers d'éléments non visibles.
  - **Nettoyage automatique** : à la fermeture, tous les écouteurs de clic d'arborescence et éléments DOM sont supprimés.
- **Conformité visuelle** : 100% SVG Redwood (`tree`, `list-tree`, `copy`, `close`). Zéro émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer sur une fiche de champ sous interface Classic : `/app/common/custom/custfield.nl?id=123`.
2. Ouvrir le volet de dépendance : vérifier que l'arborescence s'affiche avec des icônes lisibles et sans déformation de la page hôte.

### [Redwood] — Interface Moderne Oracle Redwood
1. Accéder au module sous thème Redwood.
2. Vérifier que les branches de l'arbre et les pastilles de types d'objets (Scripts, Searches, Workflows) adoptent les couleurs de statut Redwood (`info`, `neutral`).

### [Next] — Interface SuiteExperience / Next
1. Ouvrir l'outil sous interface Next.
2. Vérifier que la navigation clavier (flèches haut/bas pour parcourir les nœuds) fonctionne correctement.
3. Presser `Escape` : vérifier la fermeture instantanée du volet.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Tester le bouton *Copy Markdown* : coller dans un document et vérifier que l'arborescence hiérarchique est fidèlement retranscrite sous forme de liste à puces indentée.

### [Common] — Essais Fonctionnels Transversaux
1. **Validation d'un champ sans dépendance** : tester sur un champ neuf : vérifier l'affichage explicite *"No active dependencies detected"*.
2. **Zero-Leakage** : fermer le panneau : s'assurer qu'aucun nœud orphelin ne subsiste dans le document.

La copie JSON/Mermaid capture les données et le titre au rendu. Elle utilise le
document propriétaire, le signal et l'InspectionPanelSession réels, avec une
attente bornée de confirmation. Une réponse tardive après navigation, fermeture,
désactivation ou réouverture ne lance pas de fallback et ne modifie pas le
nouveau panneau. Une copie déjà effectuée ne peut pas être annulée. Vérification
synthétique uniquement, sans qualification live du presse-papiers.
