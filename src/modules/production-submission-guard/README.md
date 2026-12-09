# Production Submission Guard

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Lorsqu'ils gèrent plusieurs onglets simultanément (comptes Sandbox, Release Preview et Production), les administrateurs, développeurs et consultants risquent de commettre une erreur critique irréversible en cliquant par réflexe sur *Save* ou *Delete* sur un compte de **Production** alors qu'ils croyaient travailler sur un environnement de test.
- **Solution RaccoDeck** : *Production Submission Guard* offre un filet de sécurité anti-erreur absolu. Il détecte automatiquement si l'onglet courant s'exécute sur une instance de Production. Lors de tout clic sur un bouton d'action critique (*Save*, *Save & Edit*, *Submit*, *Delete*), l'action native est interceptée et suspendue. Une modale Redwood sécurisée s'affiche pour rappeler le contexte réel de production et obliger à une confirmation consciente (le bouton *Annuler* ayant le focus par défaut).

## 2. Personas Cibles
- **Administrateur NetSuite** : Protection contre les modifications accidentelles de paramètres d'entreprise ou de scripts en environnement réel.
- **Consultant Fonctionnel / ERP** : Sécurisation lors des opérations de mise en production et des ajustements de données en direct.
- **Développeur SuiteScript** : Empêchement de déploiements ou de suppressions accidentelles de scripts sur la base de production.
- **Finance & Comptabilité** : Évite les suppressions de transactions ou validations de journaux involontaires.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ Edit & View | Intercepte les actions *Submit*, *Save*, et *Delete* |
| **Interfaces NetSuite** | ✅ Redwood & Classic | S'adapte aux boutons d'actions natifs et au thème actif |
| **Types d'enregistrements** | ✅ Tous Enregistrements | Transactions, entités, déploiements de scripts, configuration |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Actif sur la fenêtre principale en environnement Production |

## 4. Guide d'Utilisation
- **Activation & Fonctionnement Automatique** :
  - Activer dans *Options > Modules > Quality of Life / Security*.
  - Le module reste totalement transparent et inactif en Sandbox (`*.sandbox.netsuite.com`), Release Preview et Demo.
  - Dès qu'une page de **Production** est détectée (`system.netsuite.com` ou URL personnalisée de compte prod), un badge discret `PROD GUARD` s'affiche près des boutons d'action.
- **Interception & Validation d'une Action Critique** :
  1. L'utilisateur clique sur *Save* ou *Delete*.
  2. L'événement de soumission natif est immédiatement suspendu.
  3. Une modale Redwood s'affiche au centre de l'écran avec une icône d'alerte et un message clair :
     *« Attention : Vous opérez sur l'environnement de PRODUCTION. Confirmez-vous l'enregistrement de cette modification ? »*
  4. Le bouton *Annuler* reçoit le focus par défaut (un appui sur Entrée ou Échap annule immédiatement l'action sans risque).
  5. Si l'utilisateur clique sur *Confirmer la soumission*, la protection est temporairement déverrouillée et le formulaire NetSuite est soumis normalement.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser un compte de test en simulant le mode production ou une Sandbox configurée en test guard.
- **Scénario UAT-01 : Interception d'un Clic Save (Happy Path)** :
  1. Naviguer sur une commande client en mode modification.
  2. Cliquer sur le bouton *Save* natif :
     - Vérifier que la page NE recharge PAS immédiatement.
     - Vérifier l'apparition de la modale de garde Redwood avec l'indicateur d'environnement.
     - Vérifier que le bouton *Annuler* est présélectionné.
  3. Appuyer sur la touche `Échap` : la modale se ferme, aucune modification n'est enregistrée.
  4. Cliquer à nouveau sur *Save*, puis cliquer sur *Confirmer la soumission* : le formulaire NetSuite se soumet correctement.
- **Scénario UAT-02 : Environnement Sandbox (Edge Cases)** :
  1. Naviguer sur une URL contenant `.sandbox.netsuite.com` :
     - Vérifier que le guard ne s'active pas et que les clics sur *Save* restent directs et fluides.
  2. Tester le raccourci clavier natif `Ctrl+S` : vérifier que la modale intercepte également le raccourci clavier.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Revenir sur la page NetSuite sans rafraîchir :
     - Tous les intercepteurs d'événements sur les boutons *Save* et *Delete* sont immédiatement déliés.
     - Les clics sur *Save* déclenchent la soumission native directe sans modale.
- **Pass Criteria (Critères de succès)** :
  - Zéro contournement possible lors d'un clic accidentel sur *Save* ou *Delete* en production.
  - Soumission normale et complète du formulaire après confirmation explicite.
  - Focus par défaut systématiquement positionné sur l'annulation.
- **Fail Signals (Signaux d'échec)** :
  - Blocage définitif de la soumission même après confirmation par l'utilisateur.
  - Interception intempestive sur les environnements Sandbox ou de test.
  - Disparition des messages d'erreur natifs de validation NetSuite.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Conçu et implémenté en clean-room lors de la Vague 2 RaccoDeck, en réponse aux incidents réels de modifications involontaires de production rapportés par la communauté des consultants NetSuite.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome sous Virtual DOM et ShadowRoot isolé. Zéro dépendance externe.
