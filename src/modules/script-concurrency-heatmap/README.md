# Script Concurrency Heatmap

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans NetSuite, la gestion des limites de concurrence de scripts (SuiteCloud Processors, limites de files d'attente Map/Reduce et Scheduled Scripts) est un défi majeur pour les administrateurs. Lorsque plusieurs scripts lourds s'exécutent simultanément, des goulets d'étranglement se forment, les files d'attente saturent et des traitements critiques prennent des heures de retard. NetSuite ne fournit aucun outil graphique natif pour visualiser la charge horaire globale sur la semaine.
- **Solution RaccoDeck** : *Script Concurrency Heatmap* offre une carte thermique interactive (grille de 24h × 7 jours, soit 168 créneaux) directement dans le Workbench RaccoDeck. Alimenté par des requêtes SuiteQL optimisées en lecture seule, il met en évidence les heures de pointe, les jours de saturation et permet d'optimiser l'ordonnancement des scripts pour lisser la charge système. Il intègre également un export CSV en 1 clic.

## 2. Personas Cibles
- **Administrateur NetSuite** : Optimisation de l'allocation des processeurs SuiteCloud et planification équilibrée des scripts récurrents.
- **Développeur SuiteScript** : Choix des meilleurs créneaux horaires pour déployer des tâches batch ou synchronisations lourdes.
- **Consultant Fonctionnel / ERP** : Diagnostic des ralentissements de fin de mois ou de clôture comptable.
- **Support & Diagnostic Helpdesk** : Détection des collisions de scripts provoquant des erreurs de concurrence (*SSS_USAGE_LIMIT_EXCEEDED*).

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ Global NetSuite | Accessible depuis n'importe quelle page NetSuite |
| **Interfaces NetSuite** | ✅ Redwood & Classic | Intégré dans le Workbench avec UI Kit Redwood |
| **Types d'enregistrements** | ✅ SuiteQL Read-Only | Interroge la table `scheduledscriptinstance` |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Isolé dans le panneau latéral Workbench |

## 4. Guide d'Utilisation
- **Activation & Accès** :
  - Activer dans *Options > Modules > Developer Tools*.
  - Ouvrir le Command Center (`Ctrl+Shift+K`) ou le panneau latéral Workbench et sélectionner *Script Concurrency Heatmap*.
- **Consultation de la Carte Thermique** :
  1. Le panneau interroge les exécutions de scripts sur les 4 dernières semaines via SuiteQL.
  2. Une grille de 168 cellules (24 colonnes horaires × 7 lignes de jours de la semaine) s'affiche.
  3. L'intensité de la couleur (palette Redwood Ambrée/Bronze) traduit la charge cumulée de chaque créneau horaire :
     - ⚪ Cellule claire : Faible charge ou inactivité.
     - 🟡 Cellule dorée : Charge modérée.
     - 🟠 Cellule ambrée intense : Pic de concurrence / Forte utilisation.
  4. Au survol ou au clic sur une cellule, une infobulle détaille : Jour, Heure (ex: *Mardi 02:00 - 03:00*), Durée cumulée d'exécution, Pourcentage de la charge hebdomadaire.
- **Indicateurs Clés & Export** :
  - Des cartes synthétiques résument le temps total d'exécution, le créneau de pointe absolu (*Peak Slot*) et le jour le plus chargé.
  - Un bouton *Export CSV* permet d'exporter l'intégralité des métriques pour analyse dans Excel ou partage managérial.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser un compte Sandbox ou Demo disposant de quelques exécutions de scripts planifiés.
- **Scénario UAT-01 : Chargement et Inspection de la Heatmap (Happy Path)** :
  1. Ouvrir le Workbench et lancer *Script Concurrency Heatmap*.
  2. Vérifier l'indicateur de chargement Redwood pendant la requête SuiteQL.
  3. Vérifier que la grille 24h × 7j s'affiche avec ses libellés d'heures (0h à 23h) et de jours (Lun à Dim).
  4. Cliquer sur la cellule la plus foncée : vérifier l'affichage des détails du créneau de pointe.
  5. Cliquer sur le bouton *Export CSV* : vérifier le téléchargement d'un fichier CSV propre contenant les 168 lignes horaires.
- **Scénario UAT-02 : Compte sans historique récent de scripts (Edge Cases)** :
  1. Exécuter sur un compte neuf ou sans scripts planifiés récents :
     - La grille s'affiche avec des cellules neutres.
     - Un message d'information indique qu'aucune exécution n'a été enregistrée sur la période.
     - Aucun crash ni erreur SuiteQL non gérée.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Fermer le panneau Workbench avec `Échap`.
  2. Vérifier l'arrêt de toute requête d'actualisation en tâche de fond.
  3. Rouvrir : vérifier que les données se réactualisent proprement sans superposition d'éléments.
- **Pass Criteria (Critères de succès)** :
  - Requête SuiteQL strictement en lecture seule sans impact sur la base de données.
  - Rendu fluide de la grille avec infobulles accessibles.
  - Export CSV conforme aux standards RFC 4180.
- **Fail Signals (Signaux d'échec)** :
  - Erreurs de syntaxe SQL ou blocage du thread principal du navigateur.
  - Débordement horizontal de la grille hors du panneau Workbench.
  - Requêtes SuiteQL déclenchées en boucle continue.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Conçu et implémenté en clean-room lors de la Vague 2 RaccoDeck, en réponse aux besoins d'optimisation d'architecture système des architectes SuiteCloud.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome utilisant l'adaptateur SuiteQL sécurisé `runReadOnlySuiteQl` et les composants Redwood de RaccoDeck. Zéro code externe.
