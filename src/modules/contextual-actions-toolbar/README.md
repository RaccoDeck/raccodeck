# Contextual Actions Toolbar

## Intention et Problème Résolu
Lorsqu'un utilisateur navigue dans NetSuite (sur une fiche client, une transaction, un script ou une recherche sauvegardée), il doit souvent accomplir des opérations annexes récurrentes : copier l'identifiant interne (`Internal ID`), récupérer l'URL canonique propre pour la transmettre à un collègue, inspecter la structure XML brute du record (`xml=T`), compter les enregistrements dépendants, ou déclencher un export de données. Dans l'interface native, ces actions nécessitent de multiples manipulations manuelles dans la barre d'adresse du navigateur ou des allers-retours dans les menus de configuration.

Le module **Contextual Actions Toolbar** résout ce besoin d'efficacité quotidienne en intégrant un bouton déclencheur contextuel discret directement à côté des barres d'actions natives ou des en-têtes de formulaires. En un clic ou via un raccourci clavier, il déploie un menu popover intelligent offrant des raccourcis taillés sur mesure pour la page active (Copie ID, URL propre, XML, Dépendances, Outils Studio), le tout avec une gestion rigoureuse des calques (`overlay lease`) et un design 100% Redwood vectoriel.

---

## Personas Cibles
- **Développeur SuiteScript (`developer`)** : Ouvre instantanément la vue XML de l'enregistrement (`xml=T`), copie l'ID interne ou ouvre les scripts et workflows du record. Le studio FSM est proposé uniquement sur une configuration FSM reconnue, lorsque le module est activé.
- **Administrateur NetSuite (`admin`)** : Vérifie le nombre d'enregistrements dépendants avant d'envisager une suppression ou une modification structurelle.
- **Consultant NetSuite (`consultant`)** : Copie des URLs propres et sans paramètres parasites pour enrichir ses comptes-rendus d'ateliers et ses guides utilisateurs.
- **Équipe Comptable & Finance (`finance`)** : Exporte rapidement les données visibles d'une transaction ou copie la référence exacte d'une facture pour le support.
- **Power User & Opérations (`power-user`)** : Accède à toutes les actions clés de la fiche d'un seul geste sans dérouler les longs menus système.
- **Support Technique (`support`)** : Récupère en quelques secondes le contexte technique complet (environnement, rôle, URL, ID, XML) pour reproduire un incident.

---

## Guide d'Utilisation et Workflows

### 1. Déclencheur Contextuel sur la Barre d'Action
Sur toute page de fiche ou de liste prise en charge :
- Le déclencheur RaccoDeck s'insère à côté des boutons natifs (ex: à droite de *Edit* / *Modifier*).
- Il est encapsulé dans un `ShadowRoot` isolé pour ne jamais hériter des styles CSS tiers ou perturber la mise en page native.
- L'icône et le chevron utilisent exclusivement des tracés SVG Redwood issus du catalogue central.

### 2. Déploiement et Sélection des Actions
- **Ouverture** : Clic direct sur le déclencheur, survol avec temporisation (120ms), ou appui sur les touches `Entrée`, `Espace` ou `Flèche Bas`.
- **Catalogue d'actions disponibles** :
  - **Copier l'identifiant interne** : Copie l'Internal ID numérique dans le presse-papier avec confirmation visuelle toast.
  - **Copier l'URL canonique** : Nettoie l'URL des paramètres superflus pour un partage direct.
  - **Afficher le XML du Record** : Ouvre l'enregistrement au format XML (`xml=T`) dans un nouvel onglet (masqué intelligemment sur Next).
  - **Compteur de dépendances** : Interroge en arrière-plan les liens vers les enregistrements dépendants.
  - **Exporter les résultats** : Déclenche l'export CSV ou JSON direct sans passer par les menus lourds de recherche.
  - **Rechercher toutes les commandes** : Bascule instantanément sur la Command Palette RaccoDeck.

« Record Scripts & Workflows » reste visible dans le menu court des fiches. Le raccourci FSM exige une fiche de custom record contenant le champ natif `custrecord_nx_json` ; une simple activation du module ou un numéro de type ne suffit pas.

### 3. Gestion d'Écran et Calques Sécurisés
- Le menu popover est géré par le gestionnaire de calques centralisé (`overlay-layer-manager`) avec bail d'occupation (`menu slot`, `free lane`).
- Positionnement intelligent recalculé au défilement et au redimensionnement (hauteur maximale plafonnée à 560px).
- Fermeture automatique à la touche `Échap` ou lors d'un clic en dehors du popover.

---

## Protocole de Recette UAT (Multi-Style Checklists for Dummies)

### [Classic] — NetSuite Classic UI
- [ ] Ouvrir une fiche client ou une facture en mode consultation sous Classic UI.
- [ ] Vérifier la présence du bouton déclencheur aligné avec la barre de boutons standard.
- [ ] Cliquer sur le déclencheur : vérifier le déploiement fluide du menu sans décalage horizontal.
- [ ] Cliquer sur « Copier l'ID interne » : vérifier que l'ID est copié dans le presse-papier et qu'une notification discrète valide l'action.
- [ ] Cliquer sur « Afficher le XML » : vérifier l'ouverture du flux XML dans un nouvel onglet.

### [Redwood] — Oracle Redwood Experience
- [ ] Naviguer sur un enregistrement sous le thème Oracle Redwood.
- [ ] Vérifier que le déclencheur et le popover respectent scrupuleusement la charte graphique Redwood (arrondis, bordures subtiles, icônes SVG).
- [ ] S'assurer que le positionnement du popover s'adapte à la barre supérieure Redwood sans être masqué.

### [Next] — Next Experience & Iframe Wrapper
- [ ] Ouvrir une page sous l'environnement Next Experience.
- [ ] Sur une transaction client en consultation, vérifier que le bouton apparaît dans la rangée d’actions de l’en-tête Next lorsque celle-ci est prête. Tester une commande avec plusieurs actions et une autorisation de retour avec uniquement le menu « … » et l’action principale. Vérifier que le formulaire intégré et la navigation du bas restent utilisables.
- [ ] Vérifier que l'option « Afficher le XML » est automatiquement masquée si l'environnement Next l'interdit.

### [Command Center] — Intégration Palette & RaccoDeck
- [ ] Ouvrir la Command Palette RaccoDeck : vérifier que l'action contextuelle est également référencée parmi les commandes rapides.
- [ ] Vérifier que la fermeture du popover (`Échap`) rend immédiatement le focus au déclencheur ou à la page sans piéger le focus clavier.

### [Common] — Sécurité, Robustesse & Zéro Risque
- [ ] 100% SVG vectoriel : aucune icône typographique ou emoji (icônes Redwood `chevron-down`, `copy`, `code`, `link`, `download`).
- [ ] Z-index < 99 : aucun dépassement sur les menus de navigation de premier niveau NetSuite.
- [ ] Zéro altération de formulaire : aucune action contextuelle n'altère l'état d'édition d'un formulaire non enregistré.

---

## Nettoyage et Zéro-Leakage (Zero-Leakage & Teardown Protocol)
Le cycle de vie du composant respecte les plus hauts standards de propreté :
- **Désactivation (`onDisable`)** :
  - Démontage immédiat des nœuds Shadow DOM injectés.
  - Libération instantanée du bail de calque (`overlay lease`) auprès du gestionnaire d'affichage.
  - Annulation de tous les minuteurs de survol (120ms / 220ms) et de fermeture différée.
  - Désinscription des écouteurs globaux `pointerdown`, `keydown`, `resize` et `scroll`.
  - Désabonnement du bus de mutations DOM (`mutation bus`).
- **Changement de page (`onPageChange`)** :
  - Purge des contextes de page précédents sans rétention de références mémoire vers les fenêtres ou iframes fermées.

---

## Maintenance et Provenance
- **Mainteneur principal** : the project owner.
- **Inspiration déclarée** : *NS Quick Actions* (VerdeOS), profil vérifié dans le registre des sources RaccoDeck.
- **Licence** : MIT — RaccoDeck Extension Lab.
