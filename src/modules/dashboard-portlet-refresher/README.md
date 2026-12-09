# Dashboard Portlet Refresher

## Intention et Problème Résolu
Sur les tableaux de bord NetSuite, les équipes opérationnelles et financières surveillent en continu des indicateurs clés (KPIs, rappels, sous-listes de commandes à expédier, factures échues, portlets personnalisés Suitelet). Pour actualiser ces informations, les utilisateurs sont contraints de cliquer manuellement sur le petit bouton d'actualisation de chaque portlet individuel, ou de recharger entièrement la page dans le navigateur — ce qui réinitialise la disposition, surcharge les serveurs NetSuite et ralentit l'expérience utilisateur.

Le module **Dashboard Portlet Refresher** apporte une solution élégante et sécurisée en intégrant un widget de rafraîchissement contrôlé directement au niveau des en-têtes de tableaux de bord. Conçu avec une approche « session-safe », il démarre systématiquement en mode pause, borne les intervalles de rafraîchissement entre 15 et 3 600 secondes, suspend toute requête lorsque l'onglet est en arrière-plan, et permet d'actualiser les portlets éligibles d'un seul clic sans rechargement de page.

---

## Personas Cibles
- **Développeur SuiteScript (`developer`)** : Surveille l'actualisation de portlets Suitelets personnalisés et vérifie le respect des quotas de gouvernance lors des rechargements.
- **Administrateur NetSuite (`admin`)** : Supervise les métriques système, les files d'attente d'intégration et les alertes d'administration sur le tableau de bord principal.
- **Consultant NetSuite (`consultant`)** : Configure des tableaux de bord dynamiques pour les comités de direction et forme les utilisateurs aux meilleures pratiques de rafraîchissement.
- **Équipe Comptable & Finance (`finance`)** : Suit l'évolution en temps réel des encaissements clients, des litiges et des validations de notes de frais en période de clôture.
- **Power User & Opérations (`power-user`)** : Garde un œil constant sur les commandes urgentes, les ruptures de stock et les retours logistiques tout au long de la journée.
- **Support Technique (`support`)** : Valide le comportement des portlets lents et s'assure que le rafraîchissement n'engendre pas d'erreurs de script côté client.

---

## Guide d'Utilisation et Workflows

### 1. Montage du Contrôle sur le Dashboard
Dès que l'utilisateur navigue sur un tableau de bord NetSuite (`/app/center/card.nl` ou page d'accueil d'un centre de rôle) :
- Le widget s'insère proprement dans l'en-tête natif du tableau de bord via un conteneur isolé en `ShadowRoot`.
- Le contrôle démarre **en pause** par mesure de précaution (aucun minuteur automatique n'est lancé à l'insu de l'utilisateur).

### 2. Actualisation Manuelle et Configuration de l'Intervalle
- **Actualiser maintenant** : Un clic sur le bouton d'actualisation (`refresh`) déclenche le rafraîchissement simultané de tous les portlets natifs reconnus et visibles.
- **Démarrage automatique (Start / Pause)** : L'utilisateur peut démarrer le compte à rebours automatique en choisissant un intervalle compris entre 15 secondes et 1 heure (3 600 s).
- Un badge visuel indique le temps restant avant la prochaine actualisation.

### 3. Suspension Intelligente (Background Tab Awareness)
- Si l'utilisateur change d'onglet dans son navigateur ou minimise la fenêtre, l'observateur de visibilité (`document.hidden`) suspend automatiquement le minuteur.
- À la réactivation de l'onglet, le compte à rebours reprend là où il s'était arrêté, évitant ainsi toute consommation inutile de ressources serveur ou quota de session.

---

## Protocole de Recette UAT (Multi-Style Checklists for Dummies)

### [Classic] — NetSuite Classic UI
- [ ] Naviguer sur le tableau de bord d'accueil en interface Classic.
- [ ] Vérifier que le widget de contrôle s'affiche près du titre principal sans décaler les menus ou boutons natifs.
- [ ] Cliquer sur « Rafraîchir » : vérifier que les icônes de rotation natives des portlets s'activent et que les données se mettent à jour.
- [ ] Activer le compte à rebours à 30 secondes : vérifier le décompte fluide et le rafraîchissement automatique à échéance.

### [Redwood] — Oracle Redwood Experience
- [ ] Se connecter sur un rôle configuré en Oracle Redwood.
- [ ] Vérifier que le widget adopte les codes visuels Redwood (bordures arrondies, typographie Oracle Display, couleurs subtiles).
- [ ] S'assurer que le widget s'intègre harmonieusement avec les tuiles de cartes et la grille Redwood sans chevauchement.

### [Next] — Next Experience & Iframe Wrapper
- [ ] Ouvrir le tableau de bord sous le conteneur Next Experience.
- [ ] Confirmer que le composant détecte correctement la structure de conteneur hôte et de contenu sans erreur d'ancrage.
- [ ] Basculer de centre de rôle via le menu : vérifier que le widget se réinitialise proprement à l'état de pause sur la nouvelle page.

### [Command Center] — Intégration Palette & RaccoDeck
- [ ] Ouvrir la Command Palette RaccoDeck et rechercher « Refresh Dashboard Portlets ».
- [ ] Déclencher l'action via le clavier : constater le déclenchement immédiat de l'actualisation sans manipulation de souris.
- [ ] Ouvrir le panneau de réglages pour ajuster l'intervalle par défaut : la valeur est sauvegardée pour les prochaines sessions.

### [Common] — Sécurité, Robustesse & Zéro Risque
- [ ] Aucune boucle infinie : vérifier que le minuteur reste strictement pausé si l'utilisateur ne clique pas sur Start.
- [ ] 100% SVG vectoriel : aucune icône texte ou emoji (icônes Redwood `refresh`, `play`, `pause`, `clock`).
- [ ] Z-index < 99 : aucun conflit avec les menus déroulants de navigation NetSuite.
- [ ] Préservation des formulaires : le rafraîchissement ne cible que les portlets de consultation et n'affecte aucun formulaire de saisie en cours.

---

## Nettoyage et Zéro-Leakage (Zero-Leakage & Teardown Protocol)
Le module suit un protocole de nettoyage rigoureux garantissant une empreinte zéro :
- **Désactivation (`onDisable`) & Changement de page (`onPageChange`)** :
  - Interruption immédiate du minuteur d'actualisation (`clearInterval` / `clearTimeout`).
  - Démontage complet du `ShadowRoot` et suppression de l'élément conteneur hôte du DOM.
  - Déconnexion de l'observateur de visibilité (`visibilitychange`) et des écouteurs de clics.
  - Suppression de toutes les souscriptions aux changements de langue ou de préférences.
- **Résilience** : En cas de déconnexion ou fermeture intempestive du Command Center, le widget de page reste isolé et peut être stoppé directement sans fuite de mémoire.

---

## Maintenance et Provenance
- **Mainteneur principal** : the project owner.
- **Inspirations déclarées** : *Dashboard Portlet Refresher clean-room module*, inspiré des attentes récurrentes de la communauté NetSuite pour la supervision opérationnelle continue.
- **Licence** : MIT — RaccoDeck Extension Lab.
