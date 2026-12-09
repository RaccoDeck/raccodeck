# Sublist Workbench

Interactive sublist inspector, column reorganizer, and data viewer for NetSuite machine tables.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, les sous-listes de transactions (articles, expéditions, taxes, comptabilité) comportent souvent des dizaines de colonnes et des centaines de lignes. Travailler sur ces tableaux natifs pose plusieurs défis :
- Les colonnes d'intérêt (prix, remises, descriptions) sont souvent reléguées très à droite, obligeant à faire défiler horizontalement la page en permanence.
- Les données textuelles longues sont tronquées sans possibilité de prévisualisation rapide.
- Auditer ou exporter les lignes d'une sous-liste vers un tableur nécessite de fastidieuses copies cellule par cellule.

### Solution RaccoDeck
Le module `sublist-workbench` injecte un volet d'assistance dédié aux sous-listes :
- **Vue tabulaire centralisée** : regroupe et affiche les lignes de la sous-liste active dans un panneau lisible et réactif.
- **Réorganisation et masquage de colonnes** : permet de masquer temporairement les colonnes superflues pour se concentrer sur les données clés.
- **Recherche instantanée par ligne** : filtre les lignes de la sous-liste en direct au fil de la frappe.
- **Export en un clic** : copie les données de la sous-liste au format tabulé prêt à coller dans Excel.
- **Zero-Leakage & Respect z-index** : intégration dans le panneau Workbench (`z-index: 85 < 99`), 100% SVG Redwood, libération intégrale des écouteurs au démontage.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Inspection des valeurs internes de colonnes et validation de calculs SuiteScript | Accès immédiat aux identifiants et données brutes |
| **Admin** | Contrôle des formulaires de saisie et des champs de ligne personnalisés | Vue d'ensemble sans défilement horizontal perpétuel |
| **Consultant** | Vérification du détail des lignes lors des recettes de facturation | Comparaison rapide des montants et remises |
| **Finance** | Rapprochement des lignes d'articles et contrôle des taux de TVA | Confort d'analyse et export direct vers Excel |
| **Power-User** | Saisie et relecture de commandes comportant de nombreuses lignes | Navigation fluide au sein des tableaux volumineux |
| **Support** | Diagnostic des incohérences de calculs sur une ligne spécifique | Localisation immédiate de la ligne problématique |

---

## 3. Guide d'Utilisation & Workflow

1. **Accès au module** : ouvrir une transaction NetSuite comportant une sous-liste (ex: commande client sur `/app/accounting/transactions/salesord.nl?id=...`).
2. **Ouverture du workbench** : lancer **Sublist Workbench** depuis la palette de commandes (`Ctrl+Shift+P`) ou depuis le Workbench.
3. **Exploration des lignes** :
   - Sélectionner la sous-liste souhaitée dans le menu déroulant (ex: *Items*, *Shipping*, *Accounting*).
   - Parcourir les lignes et colonnes dans la vue tabulaire optimisée.
4. **Filtrage et Export** :
   - Utiliser la barre de filtre pour rechercher un article ou une référence.
   - Cliquer sur *Copy TSV* pour copier les lignes filtrées dans le presse-papiers.
5. **Fermeture** : fermer le panneau ou appuyer sur `Escape`.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Hôte Workbench** : monté dans le volet latéral avec allocation d'un conteneur dédié.
- **Budgets de ressources** :
  - **Requêtes réseau** : 0 requête réseau (lecture purement locale des éléments DOM déjà présents).
  - **Nettoyage automatique** : à la fermeture du Workbench, le tableau et les écouteurs associés sont nettoyés sans fuite mémoire.
- **Conformité visuelle** : 100% SVG Redwood (`table`, `columns`, `copy`, `close`). Zéro émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer vers une commande client sous interface Classic.
2. Ouvrir le Sublist Workbench : vérifier que les lignes de la sous-liste des articles sont fidèlement extraites et affichées.

### [Redwood] — Interface Moderne Oracle Redwood
1. Accéder au module sous thème Redwood.
2. Vérifier que la table de données respecte les styles Redwood : en-têtes gris doux `#f8fafc`, bordures fines et surlignage de ligne au survol.

### [Next] — Interface SuiteExperience / Next
1. Ouvrir l'outil sous interface Next.
2. Vérifier que le défilement de la liste est fluide et que le panneau s'adapte à la largeur d'écran.
3. Presser `Escape` : vérifier la fermeture instantanée du volet.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Tester la copie des données : cliquer sur *Copy TSV*, coller dans un tableur : vérifier l'alignement des colonnes et des en-têtes.

### [Common] — Essais Fonctionnels Transversaux
1. **Validation sur formulaire sans sous-liste** : tester sur une page sans tableau : constater le message explicite *"No sublists detected on this page"*.
2. **Zero-Leakage** : fermer le panneau : s'assurer qu'aucun nœud orphelin ne subsiste dans le document.

### Cohabitation des numéros de ligne

Le nettoyage retire uniquement les cellules de numérotation créées par ce
Workbench. Les cellules natives et celles d'un autre module restent intactes.
Les tests avec les vrais producteurs couvrent les deux ordres d'activation,
le retrait d'un propriétaire et l'arrivée tardive d'un en-tête ; aucun en-tête
supplémentaire n'est ajouté lorsqu'un pair possède déjà la numérotation.
Ces preuves locales ne remplacent pas la vérification géométrique dans NetSuite.
