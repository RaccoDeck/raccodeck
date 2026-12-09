# Script Debugger 2.1 Enhancer

## Restauration de l'Execution Log

Les sélecteurs sont dédupliqués et la première valeur inline de `display`, sa priorité et le marqueur préexistant sont conservés par élément. Des changements de runtime répétés ne remplacent pas la baseline par `none`. Retour à une autre version et teardown restaurent uniquement les valeurs encore possédées ; les changements externes et les nouvelles cibles natives sont préservés. Un ancien cleanup ne dispose pas le nouveau runtime dans un autre document. Le choix automatique de version garde son contrat existant : cette correction traite visibilité et nettoyage, pas exécution de scripts. Validation synthétique, non qualifiée live.

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Lors de l'ouverture du Débogueur de script NetSuite (`/app/common/scripting/scriptdebugger.nl`), NetSuite sélectionne par défaut une ancienne version de SuiteScript (1.0 ou 2.0) au lieu de SuiteScript 2.1 (moderne, avec support ES6+). De plus, en version 2.1, le sous-onglet natif *Execution Log* ne fonctionne pas et reste vide en raison d'une limitation native d'Oracle, ce qui perturbe les développeurs qui cherchent vainement leurs logs à cet endroit.
- **Solution RaccoDeck** : *Script Debugger 2.1 Enhancer* pré-sélectionne automatiquement SuiteScript 2.1 à l'arrivée sur le débogueur, masque l'onglet *Execution Log* non fonctionnel en mode 2.1 pour clarifier l'interface, et affiche un badge explicatif Redwood. Si l'utilisateur re-sélectionne manuellement la version 1.0 ou 2.0, l'onglet natif est instantanément restauré.

## 2. Personas Cibles
- **Développeur SuiteScript** : Gain de temps systématique lors des sessions de débogage de scripts complexes en SuiteScript 2.1.
- **Administrateur NetSuite** : Diagnostic rapide de scripts sans devoir basculer manuellement la version du débogueur.
- **Support & Diagnostic Helpdesk** : Test de reproduction de scripts avec l'environnement d'exécution moderne.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ Debugger Page | Spécifique à `/app/common/scripting/scriptdebugger.nl` |
| **Interfaces NetSuite** | ✅ Redwood & Classic | S'adapte à l'interface du débogueur NetSuite |
| **Types d'enregistrements** | ✅ SuiteScript | Compatible scripts SuiteScript 1.0, 2.0 et 2.1 |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Actif sur la fenêtre principale du débogueur |

## 4. Guide d'Utilisation
- **Activation & Fonctionnement Automatique** :
  - Activer dans *Options > Modules > Developer Tools*.
  - Naviguer vers *Personnalisation > Scripts > Débogueur de script* (`/app/common/scripting/scriptdebugger.nl`).
- **Comportement Automatique** :
  1. À l'ouverture de la page, le sélecteur de version API est automatiquement positionné sur **SuiteScript 2.1**.
  2. Le sous-onglet *Execution Log* est masqué pour éviter toute confusion, et un badge discret Redwood indique : *« Logs SS 2.1 disponibles dans la console de debug ou logs d'enregistrement »*.
  3. Si l'on change manuellement la version pour repasser en 1.0 ou 2.0, le sous-onglet *Execution Log* réapparaît immédiatement sans recharger la page.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser un compte Sandbox ou Demo avec accès au débogueur de script.
- **Scénario UAT-01 : Ouverture du Débogueur (Happy Path)** :
  1. Accéder à `/app/common/scripting/scriptdebugger.nl`.
  2. Vérifier que le menu déroulant de version de script est bien sur `SuiteScript 2.1`.
  3. Vérifier que l'onglet *Execution Log* est masqué et que le badge d'information est présent.
  4. Sélectionner `SuiteScript 2.0` dans la liste : vérifier que l'onglet *Execution Log* réapparaît instantanément.
  5. Resélectionner `SuiteScript 2.1` : vérifier que l'onglet se masque à nouveau proprement.
- **Scénario UAT-02 : Script avec point d'arrêt (Edge Cases)** :
  1. Charger un script de test avec des points d'arrêt et lancer le débogage.
  2. Vérifier que l'exécution pas-à-pas (*Step Into*, *Step Over*) fonctionne normalement sans blocage.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Revenir sur le débogueur :
     - Le sous-onglet *Execution Log* redevient visible par défaut.
     - Le badge d'explication Redwood est retiré.
     - Aucune interception des sélecteurs de version ne persiste.
- **Pass Criteria (Critères de succès)** :
  - Sélection automatique de SuiteScript 2.1 sans erreur de script.
  - Zéro régression sur les fonctions natives du débogueur NetSuite.
  - Réactivité instantanée lors du changement de version.
- **Fail Signals (Signaux d'échec)** :
  - Blocage du lancement du débogueur ou console d'exécution inactive.
  - Impossibilité de revenir à SuiteScript 1.0 ou 2.0.
  - Erreurs d'évaluation de variables dans le débogueur.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Conçu et implémenté en clean-room lors de la Vague 2 RaccoDeck, en réponse aux frustrations unanimes des développeurs SuiteScript exprimées sur les forums officiels Oracle NetSuite.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome respectant les standards de cycle de vie et d'observation DOM de RaccoDeck.
