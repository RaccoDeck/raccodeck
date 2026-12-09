# Sublist Shift Range Select

## Intention et Problème Résolu
Dans NetSuite, la sélection de lignes multiples dans des sous-listes volumineuses (telles que le paiement groupé de factures fournisseurs, l'application de règlements clients, la préparation de commandes ou la validation en masse de notes de frais) impose de cocher manuellement chaque case à cocher une par une. Cette répétition est fastidieuse, génère des troubles musculo-squelettiques et ralentit considérablement la productivité des équipes administratives et financières.

Le module **Sublist Shift Range Select** apporte un gain d'efficacité immédiat en transposant le comportement standard de sélection par intervalle (Shift + Clic) dans les sous-listes NetSuite. En cliquant sur une première case (ancre), puis en maintenant la touche `Shift` enfoncée tout en cliquant sur une seconde case de la même colonne, toutes les cases intermédiaires actives s'alignent instantanément sur l'état de la cible. Le module émet les événements natifs `change` nécessaires pour que les scripts métiers de recalcul (totaux, montants appliqués) s'exécutent en toute fluidité.

---

## Personas Cibles
- **Développeur SuiteScript (`developer`)** : S'assure que l'émission des événements `change` déclenche correctement les Client Scripts (`fieldChanged`, `validateLine`) sans saturation de pile d'appels.
- **Administrateur NetSuite (`admin`)** : Améliore le confort de travail des équipes métiers sur les écrans standards à fort volume de saisie.
- **Consultant NetSuite (`consultant`)** : Forme les utilisateurs finaux aux raccourcis d'efficacité lors du déploiement des modules comptables et logistiques.
- **Équipe Comptable & Finance (`finance`)** : Coche en un seul geste 50 factures à régler dans l'écran de paiement fournisseurs (`Pay Bills`) ou de rapprochement bancaire.
- **Power User & Opérations (`power-user`)** : Sélectionne rapidement des lots d'articles à expédier ou à réceptionner en entrepôt.
- **Support Technique (`support`)** : Valide la robustesse de la sélection lors de signalements de blocages ou de comportements asynchrones.

---

## Guide d'Utilisation et Workflows

### 1. Sélection par Intervalle (Shift + Clic)
1. Naviguer sur un écran de transaction ou de traitement de sous-liste (ex: *Transactions > Payables > Pay Bills*).
2. Cliquer normalement sur la case à cocher de la première ligne souhaitée (cette action définit l'ancre de départ).
3. Faire défiler la table jusqu'à la dernière ligne souhaitée.
4. Maintenir la touche **Shift** enfoncée et cliquer sur la case à cocher de la dernière ligne.
5. **Résultat** : Toutes les cases à cocher actives situées entre l'ancre et la cible dans la même colonne prennent la même valeur (cochée ou décochée) que la case cible.

### 2. Prise en Charge des Wrappers NetSuite
- Le module détecte nativement les balises `<input type="checkbox">` ainsi que les wrappers graphiques spécifiques à NetSuite (`.checkboximage` et `.uir-checkbox`).
- Les lignes désactivées (`disabled`) ou en lecture seule sont automatiquement ignorées pour préserver la cohérence des droits applicatifs.
- Un drapeau anti-réentrance empêche toute boucle infinie d'événements lors de l'application de l'intervalle.

---

## Protocole de Recette UAT (Multi-Style Checklists for Dummies)

### [Classic] — NetSuite Classic UI
- [ ] Ouvrir l'écran de paiement groupé de factures (*Pay Bills*) sous Classic UI.
- [ ] Cocher la ligne 5 : constater qu'elle devient cochée.
- [ ] Maintenir `Shift` et cliquer sur la case à cocher de la ligne 25 : constater que les lignes 5 à 25 sont toutes cochées.
- [ ] Vérifier que le total en bas d'écran (Total Amount) se recalcule fidèlement grâce à l'émission des événements `change`.
- [ ] Maintenir `Shift` et cliquer à nouveau sur la case 25 décochée : vérifier que toutes les lignes de la plage se décochent.

### [Redwood] — Oracle Redwood Experience
- [ ] Accéder à un écran de sous-liste sous l'interface Oracle Redwood.
- [ ] Exécuter une sélection Shift+Clic sur une table Redwood (Oracle JET).
- [ ] Vérifier que l'état visuel des cases à cocher bascule instantanément sans artefact graphique.

### [Next] — Next Experience & Iframe Wrapper
- [ ] Ouvrir une sous-liste sous l'environnement Next Experience.
- [ ] Vérifier que l'écouteur en phase de capture sur le document de contenu résolu capte bien l'événement Shift+Clic sans blocage d'iframe.
- [ ] Changer d'enregistrement ou de sous-onglet : vérifier que la nouvelle sous-liste réagit immédiatement.

### [Command Center] — Intégration Palette & RaccoDeck
- [ ] Ouvrir la Command Palette RaccoDeck : vérifier que le module est bien activé dans la liste des extensions actives.
- [ ] Vérifier que le déclenchement de la sélection multiple n'interfère pas avec les raccourcis de navigation de la palette.

### [Common] — Sécurité, Robustesse & Zéro Risque
- [ ] Zéro soumission non sollicitée : la sélection modifie l'état visuel du formulaire mais ne soumet jamais la page au serveur.
- [ ] 100% SVG vectoriel dans l'interface de configuration : aucune utilisation d'émojis.
- [ ] Z-index < 99 : aucun élément visuel persistant ne vient perturber la hiérarchie d'affichage.

---

## Nettoyage et Zéro-Leakage (Zero-Leakage & Teardown Protocol)
Le module respecte une politique de déconnexion immédiate :
- **Désactivation (`onDisable`)** :
  - Suppression immédiate de l'écouteur `click` rattaché en phase de capture sur le document.
  - Réinitialisation de la variable globale d'ancre (`globalAnchor = null`).
  - Réinitialisation du verrou de traitement de plage (`isProcessingRange = false`).
  - Libération de toutes les références DOM vers les éléments de cellules et tables inspectés.
- **Changement de page (`onPageChange`)** :
  - Détachement propre de l'écouteur précédent avant réattachement éventuel sur le nouveau document de contenu.

---

## Maintenance et Provenance
- **Mainteneur principal** : the project owner.
- **Inspiration déclarée** : *NetSuite Full Tools* (irodori.ciel), profil vérifié dans le registre des sources RaccoDeck.
- **Licence** : MIT — RaccoDeck Extension Lab.
