# Compatibility Matrix

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans un projet d'extension d'envergure comportant plus de 175 fonctionnalités réparties sur différentes interfaces (Classic UI, Redwood UI, NextService FSM), différents profils de sécurité (`read`, `export`, `write`) et plusieurs moteurs de rendu navigateur (Chromium, Firefox, Safari), il est crucial pour les équipes de développement et de QA de disposer d'une visibilité claire et consolidée de la couverture de compatibilité sans devoir inspecter manuellement chaque fichier de manifeste.
- **Solution RaccoDeck** : *Compatibility Matrix* génère un tableau dynamique en direct répertoriant l'ensemble des modules enregistrés dans le catalogue RaccoDeck. Il affiche pour chaque module sa surface d'injection, son niveau de risque, ses dépendances de capacités UI, et son statut de compatibilité certifié sur NetSuite Classic, Oracle Redwood, NextService, ainsi que sur les navigateurs supportés. Un bouton permet d'exporter l'intégralité de la matrice au format JSON pour les audits de qualification automatisés.

## 2. Personas Cibles
- **Développeur Plateforme RaccoDeck** : Suivi de la couverture des fonctionnalités, détection des lacunes de support UI et validation des capacités déclarées.
- **Testeur QA & Recetteur UAT** : Élaboration de plans de test multi-environnements et vérification des critères d'admissibilité par navigateur.
- **Administrateur NetSuite** : Vérification de la compatibilité technique de l'extension avant un déploiement massif auprès d'équipes travaillant sur Redwood ou Classic.
- **Auditeur Technique / Architecte SI** : Analyse des niveaux de risque et validation de la gouvernance d'accès aux APIs.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ View & Edit | Tableau de bord consultable à tout moment via le Workbench |
| **Interfaces NetSuite** | ✅ Redwood, Classic & Next | Affiche le statut d'adéquation pour chaque interface |
| **Navigateurs certifiés** | ✅ Chromium & Firefox | Matrice multi-navigateur avec détection explicite |
| **Niveaux de risque** | ✅ Tous niveaux | Répertorie les modules `read`, `export`, `write` et `destructive` |

## 4. Guide d'Utilisation
- **Activation & Accès** :
  - Activer dans *Options > Modules > Outils Développeur & Admin*.
  - Ouvrir la palette de commandes ou le Workbench RaccoDeck et sélectionner *Compatibility Matrix*.
- **Consultation de la Matrice** :
  1. Le tableau présente la liste exhaustive des fonctionnalités enregistrées :
     - **Feature** : Identifiant unique du module.
     - **Surface** : Surface d'ancrage (ex: `launcher`, `content`, `popup`).
     - **Risk** : Classification de sécurité (`read`, `export`, `write`, `destructive`).
     - **Capabilities** : Prérequis techniques (ex: `overlay-host`, `command-palette`).
     - **Classic / Redwood / Next** : Indicateur de compatibilité de l'interface (`supported`, `unsupported`, `pending`).
     - **Browsers** : Navigateurs validés (Chromium, Firefox, Safari).
- **Export des Données** :
  - Cliquer sur le bouton *Copy JSON* pour exporter la structure complète dans le presse-papier, facilitant son intégration dans des scripts de CI/CD ou des rapports d'audit.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Toute session de test dans un navigateur Chromium ou Firefox.
- **Scénario UAT-01 : Consultation Exhaustive de la Matrice (Happy Path)** :
  1. Lancer *Compatibility Matrix* depuis le Workbench.
  2. Vérifier que le nombre total de modules affiché dans le résumé correspond exactement au registre actif.
  3. Vérifier que les colonnes Classic, Redwood et Next sont correctement renseignées pour chaque ligne.
  4. Vérifier que la table utilise le composant standardisé `createDataTable` avec un rendu lisible et responsive.
- **Scénario UAT-02 : Export des Données de Qualification (Data Export)** :
  1. Cliquer sur le bouton *Copy JSON*.
  2. Coller le contenu dans un validateur JSON ou un éditeur externe : vérifier que la structure est un tableau d'objets valide contenant l'ensemble des métadonnées de compatibilité.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Lifecycle & Cleanup)** :
  1. Fermer le volet du Workbench.
  2. Vérifier que le conteneur du tableau de bord est immédiatement vidé et que les écouteurs du bouton de copie sont désalloués.
  3. S'assurer qu'aucun résidu de style ou de layout n'affecte l'expérience utilisateur NetSuite native.
- **Pass Criteria (Critères de succès)** :
  - Rendu instantané du tableau même avec plus de 175 modules.
  - Export JSON syntaxiquement parfait et complet.
  - Nettoyage DOM rigoureux sans fuite mémoire.
- **Fail Signals (Signaux d'échec)** :
  - Tableau vide ou module manquant lors du rendu initial.
  - Blocage de l'interface lors de la génération de l'export JSON.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Conçu spécifiquement pour le socle d'ingénierie et d'assurance qualité RaccoDeck (Core Platform Architecture).
- **Gouvernance Clean-Room** : Code 100% original développé en TypeScript strict sans librairie tierce d'export ni composants propriétaires.
