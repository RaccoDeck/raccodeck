# Record Tab Presets

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Les utilisateurs NetSuite effectuent quotidiennement des routines complexes nécessitant d'ouvrir systématiquement 5 à 10 onglets précis (ex: pour la clôture mensuelle : Balance, Grand Livre, Écritures de régularisation, Rapprochement bancaire ; ou pour le déploiement : Scripts, Déploiements, Logs, Rôles). Ouvrir ces pages manuellement chaque matin ou à chaque changement de dossier est rébarbatif et propice aux oublis.
- **Solution RaccoDeck** : *Record Tab Presets* permet d'enregistrer des ensembles d'onglets métiers personnalisés (*Presets*) et de les ouvrir en 1 seul clic. Accessible depuis le Workbench, il permet d'ajouter l'enregistrement courant à un preset existant, de créer de nouvelles routines de travail et d'organiser ses sessions en toute sécurité sans encombrement.

## 2. Personas Cibles
- **Finance & Comptabilité** : Lancement en 1 clic de tous les écrans nécessaires à la clôture mensuelle ou aux réconciliations de fin de semaine.
- **Administrateur NetSuite** : Ouverture simultanée de la suite d'outils d'administration (Rôles, Logs, Déploiements, Enable Features).
- **Power User / Opérations** : Routines de traitement des commandes, livraisons et facturation clients.
- **Consultant Fonctionnel / ERP** : Organisation de sessions de recette thématiques (Ventes, Achats, Stocks).

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ Global NetSuite | Accessible depuis le Workbench sur n'importe quel écran |
| **Interfaces NetSuite** | ✅ Redwood & Classic | Intégré dans le Workbench avec UI Kit Redwood |
| **Types d'enregistrements** | ✅ Toutes URLs NetSuite | Enregistre les liens vers transactions, listes, rapports, setup |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Gère l'ouverture des onglets au niveau du navigateur |

## 4. Guide d'Utilisation
- **Activation & Accès** :
  - Activer dans *Options > Modules > Navigation & Session*.
  - Ouvrir le Workbench RaccoDeck et sélectionner *Record Tab Presets*.
- **Création et Gestion des Ensembles d'Onglets** :
  1. **Créer un nouveau Preset** : Cliquer sur *Nouveau Preset* et saisir un nom explicite (ex: `Clôture Mensuelle`, `Débogage Script`).
  2. **Ajouter l'onglet courant** : Cliquer sur *Ajouter la page courante* pour inclure l'enregistrement NetSuite actuellement ouvert dans le preset sélectionné.
  3. **Lancer un Preset** : Cliquer sur le bouton *Ouvrir les onglets* pour ouvrir l'ensemble des pages enregistrées dans des onglets de navigateur séparés.
  4. **Suppression** : Un bouton de corbeille permet de retirer un lien ou de supprimer un ensemble devenu obsolète.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser un compte Sandbox avec 2 à 3 fiches de démo ouvertes.
- **Scénario UAT-01 : Création et Lancement d'un Preset (Happy Path)** :
  1. Ouvrir le Workbench et se positionner sur *Record Tab Presets*.
  2. Créer un preset nommé `Test Routine`.
  3. Naviguer sur une commande démo et cliquer sur *Ajouter la page courante* dans le Workbench : vérifier que le lien apparaît dans le preset.
  4. Naviguer sur une fiche client démo et l'ajouter également : vérifier que le compteur indique 2 liens.
  5. Cliquer sur *Ouvrir les onglets* : vérifier que 2 nouveaux onglets s'ouvrent vers la commande et le client ciblés.
- **Scénario UAT-02 : Tentative d'ajout d'une URL non NetSuite (Edge Cases)** :
  1. Tenter d'ajouter une URL externe ou invalide : vérifier que le module bloque l'enregistrement et signale que seules les URLs NetSuite sont autorisées.
  2. Supprimer un lien du preset : vérifier la mise à jour immédiate du stockage.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Fermer le panneau Workbench : vérifier qu'aucun listener résiduel ne persiste.
  2. Désactiver le module dans Options : vérifier que les données restent stockées en toute sécurité dans le stockage d'extension sans fuite mémoire.
- **Pass Criteria (Critères de succès)** :
  - Persistance exacte des listes d'URLs dans le stockage de l'extension.
  - Ouverture sécurisée des onglets avec `noopener,noreferrer`.
  - Contrôle strict de l'appartenance des URLs au domaine NetSuite.
- **Fail Signals (Signaux d'échec)** :
  - Blocage par le bloqueur de popups du navigateur sans notification.
  - Perte inattendue des presets enregistrés suite au rechargement de page.
  - Crash lors de la manipulation de listes vides.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par les outils d'organisation d'onglets de la communauté NetSuite tels que *Tab Session Pro - NetSuite Tab Groups*.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome s'appuyant sur le client de stockage d'extension typé de RaccoDeck et l'UI Redwood. Zéro code externe.
