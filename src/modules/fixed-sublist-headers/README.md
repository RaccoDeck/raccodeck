# Fixed Sublist Headers

## Intention et Problème Résolu
Dans NetSuite, la consultation et la saisie de lignes dans des sous-listes volumineuses (transactions avec des centaines d'articles, journaux d'écritures, reconciliations bancaires) deviennent rapidement fastidieuses : dès que l'utilisateur fait défiler la table vers le bas, les en-têtes de colonnes disparaissent de la vue. Cela entraîne des erreurs de saisie, des confusions de colonnes et une fatigue oculaire notable.

Le module **Fixed Sublist Headers** résout ce problème d'ergonomie en figeant de manière fluide les en-têtes de sous-listes (sticky headers) et la première colonne (freeze first column), tout en offrant des options de compacité visuelle (hauteur de lignes, paddings, navigation dense). Il intègre les comportements de fusion d'ergonomie sans altérer les données de formulaires ni soumettre de requêtes d'écriture.

---

## Personas Cibles
- **Développeur SuiteScript (`developer`)** : Contrôle l'alignement des sous-listes personnalisées lors de l'exécution de Client Scripts et valide l'absence d'interférences de scrolling.
- **Administrateur NetSuite (`admin`)** : Configure l'ergonomie globale des fiches d'enregistrements et optimise la densité d'affichage pour les équipes métiers.
- **Consultant NetSuite (`consultant`)** : Démontre aux utilisateurs finaux comment naviguer confortablement dans les transactions complexes lors des ateliers de formation.
- **Équipe Comptable & Finance (`finance`)** : Saisit et vérifie des journaux d'écritures ou des factures multi-lignes sans perdre de vue les colonnes Débit, Crédit, Taxe et Département.
- **Power User & Opérations (`power-user`)** : Traite rapidement des commandes client et des expéditions comportant des dizaines d'articles en stock.
- **Support Technique (`support`)** : Diagnostique les signalements de décalage d'affichage ou de lisibilité sur différentes résolutions d'écran.

---

## Guide d'Utilisation et Workflows

### 1. Activation et Paramètres
Le module s'active depuis le panneau de configuration RaccoDeck. Les réglages disponibles incluent :
- `topOffset` (0–500px, défaut 0) : Décalage vertical supérieur pour respecter les barres fixes d'en-tête NetSuite.
- `freezeFirstColumn` (booléen, défaut `false`) : Fige la première colonne visible de chaque ligne.
- `constrainSublistHeight` (booléen, défaut `false`) : Limite la hauteur maximale des conteneurs de sous-listes (`max(240px, calc(100vh - 299px))`) pour éviter un défilement infini de la page entière.
- `stickyTabs` (booléen, défaut `false`) : Maintient les onglets de sous-listes visibles en haut lors du défilement.
- `colorFieldGroups` (booléen, défaut `false`) : Ajoute une teinte Redwood subtile aux en-têtes de groupes de champs.
- `compactDensity` & `compactNavigation` (booléens) : Réduit la hauteur des lignes et des menus déroulants pour maximiser l'espace d'information utile.
- `nowrapHeaders` (booléen, défaut `false`) : Empêche le retour à la ligne automatique des intitulés de colonnes.

### 2. Défilement Sticky & Recalcul Dynamique
Lorsque l'utilisateur fait défiler une sous-liste :
- Les éléments `thead tr th` ou sélecteurs natifs de grille adoptent une position `sticky` avec un `z-index` contrôlé (< 99).
- Si `freezeFirstColumn` est actif, un observateur de redimensionnement et de mutation recalcule la première cellule visible et applique la classe appropriée sans altérer les attributs natifs NetSuite.

---

## Protocole de Recette UAT (Multi-Style Checklists for Dummies)

### [Classic] — NetSuite Classic UI
- [ ] Ouvrir une facture client ou une commande fournisseur comportant plus de 30 lignes.
- [ ] Faire défiler la table vers le bas : les en-têtes de colonnes (Item, Description, Quantity, Rate, Amount) restent parfaitement visibles et alignés avec les données.
- [ ] Vérifier que le survol des colonnes natives NetSuite et le tri (si disponible) fonctionnent sans blocage de clic.
- [ ] Activer `freezeFirstColumn` : faire défiler horizontalement, la première colonne reste ancrée à gauche.
- [ ] Vérifier que le menu déroulant natif en haut de page n'est jamais masqué par l'en-tête collant (respect du z-index < 99).

### [Redwood] — Oracle Redwood Experience
- [ ] Accéder à un enregistrement sous le thème Redwood Experience.
- [ ] Constater le rendu visuel harmonieux des bordures et des teintes sans déformation des composants Oracle JET.
- [ ] Vérifier que les variables CSS Redwood (`--oj-core-*`) s'accordent avec le positionnement sticky.
- [ ] Activer `colorFieldGroups` : vérifier que les en-têtes de fieldgroups arborent une coloration Redwood cohérente sans artefacts de contraste.

### [Next] — Next Experience & Iframe Wrapper
- [ ] Charger un enregistrement au sein du conteneur Next Experience.
- [ ] S'assurer que le pont de style cible correctement le document de contenu résolu (`contentDocument`).
- [ ] Défiler verticalement : vérifier que le conteneur iframe interne gère correctement son viewport et que les en-têtes restent sticky.
- [ ] Remplacer dynamiquement l'enregistrement (navigation SPA) : vérifier que le recalcul s'exécute immédiatement.

### [Command Center] — Intégration Palette & RaccoDeck
- [ ] Ouvrir la Command Palette RaccoDeck (`Ctrl+Shift+K` ou `Cmd+Shift+K`) au-dessus de la sous-liste en défilement.
- [ ] Vérifier que la palette et ses sous-menus s'affichent nettement au-dessus des en-têtes sticky (pas de superposition inversée).
- [ ] Ajuster le `topOffset` depuis les réglages RaccoDeck et observer l'application immédiate du décalage sans rechargement de page.

### [Common] — Raccourcis, Résilience & Données
- [ ] Aucun caractère emoji ou icône basique : 100% SVG vectoriel conforme aux standards visuels.
- [ ] Zéro écriture : s'assurer qu'aucune modification de valeur, sélection ou événement de soumission n'est déclenché par le défilement.
- [ ] Vérifier le comportement en mode zoom 125% et 150% : aucun chevauchement de colonnes ni coupure de texte.

---

## Nettoyage et Zéro-Leakage (Zero-Leakage & Teardown Protocol)

Le watcher partagé du runtime notifie désormais la réconciliation lorsque le
service existant accepte un nouveau document de contenu, un nouveau shell ou
une route enfant différente, y compris après load/remplacement/retrait de
`classicIframe`. Le scope de page retire alors les styles de l'ancien document
avant le montage du nouveau. Les mutations ordinaires de lignes ou d'UI possédée
ne déclenchent pas cette réconciliation. Les preuves locales sur sources et DOM
synthétique ne constituent pas une qualification de l'extension installée ou
d'un compte NetSuite authentifié.

Le module implémente une politique stricte d'élimination des fuites de mémoire et de style :
- **Désactivation (`onDisable`)** :
  - Déconnexion immédiate du `ResizeObserver` et des micro-tâches de détection de première cellule.
  - Suppression de l'écouteur d'événement `resize` sur la fenêtre hôte.
  - Restauration du style natif via le `native-style-bridge` en supprimant le marqueur de classe appliqué sur `document.body`.
  - Élimination complète de tous les marqueurs de cellules (`first-visible-cell`).
- **Changement de document (`onPageChange`)** :
  - Réinitialisation complète des références DOM pour éviter la rétention de noeuds détachés d'iframes précédentes.
  - Aucune persistance de styles orphelins dans les balises `<head>`.

---

## Maintenance et Provenance
La coexistence des sous-listes utilise des propriétés possédées séparément :
peinture, texte mesuré, isolation des tables/grilles et priorité temporaire des
ancêtres de popups. La fermeture d'un popup restitue son `z-index` et sa priorité
sans retirer la peinture ni les autres propriétaires. Une valeur ou priorité
étrangère entraîne la cession de cette propriété pour le montage courant.

Le montage enregistre son nettoyage avant toute mutation et l'initialisation des
surfaces possède son propre rollback. Une panne d'un getter natif ou d'un écouteur
pendant cette initialisation retire indépendamment les ressources déjà acquises.
La régression locale utilise l'entrée réelle ; elle ne qualifie pas une session
NetSuite ou les interactions dans l'extension installée.

Le lecteur passif typé capture les nœuds de popups natifs à un instant donné,
puis le module vérifie le document, la génération et leur ascendance. Il ne
déplace aucun popup et ne déclenche aucune action native. Une modification
silencieuse du contrôleur JavaScript après capture reste non vérifiée : ce
résultat n'autorise jamais une ouverture, sélection ou écriture. Le bandeau
sémantique `panel` et l'isolation restent à qualifier par des clics et captures
dans les deux moteurs, dans chaque topologie supportée.

La correction de texte concerne uniquement les cellules possédées dont le fond
effectif est un solide mesurable, avec les tokens Color Theme réellement actifs.
Elle préserve les fonds, images, valeurs et couleurs indépendantes des contrôles.
Les images, effets et peintures indéterminables restent inconnus ; un contraste
solide connu insuffisant ne devient pas « inconnu ». Aucune conformité de la
cellule entière ou d'un compte NetSuite n'est déduite du calcul local.

- **Mainteneur principal** : the project owner.
- **Inspirations déclarées** : *NetSuite Utils* (George Harrington) et *SuiteAdvanced for NetSuite* (Adam Smith / burkybang), profils vérifiés dans le registre des sources.
- **Licence** : MIT — RaccoDeck Extension Lab.
