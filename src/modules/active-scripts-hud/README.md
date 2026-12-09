# Active Scripts & Workflows HUD

Politique d'activation (2026-10-01) : désactivé par défaut. Les choix explicites enregistrés ou importés restent prioritaires ; ce changement ne migre ni ne réinitialise les préférences. Le statut expérimental et les limites de qualification demeurent.

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Lorsqu'un enregistrement met du temps à se charger, qu'un champ se réinitialise de manière inattendue ou qu'une erreur de validation survient à la sauvegarde, les développeurs et administrateurs doivent savoir exactement quels scripts s'exécutent sur la page. Dans NetSuite standard, cette information est éclatée entre l'onglet *Customization*, la page des déploiements de scripts et l'historique des workflows, imposant d'ouvrir de multiples onglets et de fouiller dans les paramètres du formulaire.
- **Solution RaccoDeck** : *Active Scripts & Workflows HUD* ajoute un indicateur compact (HUD) directement dans l'en-tête de l'enregistrement. D'un simple clic, il ouvre un tiroir latéral Redwood listant en direct tous les Client Scripts, User Events et Workflows actifs sur la page avec leur type, statut de déploiement (Testing/Released), version SuiteScript (1.0, 2.0, 2.1) et un lien direct vers la fiche de chaque script.

## 2. Personas Cibles
- **Développeur SuiteScript** : Diagnostic immédiat des déclencheurs `pageInit`, `fieldChanged`, `validateLine`, identification des conflits d'exécution entre scripts multiples.
- **Administrateur NetSuite** : Audit rapide des automatisations déployées sur un type d'enregistrement sans quitter la vue métier.
- **Support & Diagnostic Helpdesk** : Détermination rapide de la cause d'un blocage (erreur causée par un User Event ou un Workflow spécifique).
- **Consultant Fonctionnel / ERP** : Recette et vérification de la séquence de déclenchement des actions SuiteFlow.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ View & Edit | Introspection des scripts déployés en consultation et modification |
| **Interfaces NetSuite** | ✅ Redwood & Classic | S'ancre sur `record.actions` avec tiroir sous Shadow DOM |
| **Types d'enregistrements** | ✅ Standard & Custom | Compatible transactions, fiches entités et custom records |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Actif sur le document d'enregistrement principal |

## 4. Guide d'Utilisation
- **Activation & Accès** :
  - Activer dans *Options > Modules > Developer Tools*.
  - Sur n'importe quelle fiche d'enregistrement NetSuite, un bouton avec l'icône de script apparaît dans la barre d'actions supérieure.
- **Consultation des Automatisations Actives** :
  1. Cliquer sur le bouton *Active Scripts* : un tiroir latéral Redwood s'ouvre sur la droite sans bloquer la vue principale.
  2. Le tiroir regroupe les scripts par catégorie :
     - 📜 **Client Scripts** : Scripts exécutés dans le navigateur du client avec leurs points d'entrée déclarés (`pageInit`, `saveRecord`, etc.).
     - ⚙️ **User Event Scripts** : Scripts exécutés sur le serveur (`beforeLoad`, `beforeSubmit`, `afterSubmit`).
     - 🔄 **Workflows (SuiteFlow)** : Processus automatisés en cours d'exécution et état courant de l'instance.
  3. Chaque carte de script affiche son ID (`customscript_*`), sa version de runtime (ex: `2.1`), et son mode (`Testing` ou `Released`).
  4. Un clic sur le nom du script ouvre sa fiche de définition dans un nouvel onglet pour analyse immédiate.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser un compte Sandbox sur un enregistrement disposant d'au moins un Client Script et un Workflow (ex: devis ou commande).
- **Scénario UAT-01 : Introspection Complète des Scripts sur une Commande (Happy Path)** :
  1. Ouvrir une commande client en mode modification.
  2. Cliquer sur le bouton *Active Scripts HUD* : le tiroir s'ouvre avec une animation fluide Redwood.
  3. Vérifier que la liste des Client Scripts rattachés au formulaire s'affiche correctement avec leurs noms et identifiants.
  4. Vérifier que les User Events associés au type `salesorder` sont répertoriés.
  5. Cliquer sur un script : vérifier que sa page NetSuite `/app/common/scripting/script.nl?id=...` s'ouvre dans un nouvel onglet.
- **Scénario UAT-02 : Enregistrement sans script personnalisé (Edge Cases)** :
  1. Ouvrir un type d'enregistrement brut sans aucune personnalisation :
     - Le tiroir affiche un message d'état vide convivial (*« Aucune personnalisation active sur cet enregistrement »*).
     - Aucun message d'erreur en console.
  2. Fermer le tiroir avec la touche `Échap` ou la croix de fermeture : le tiroir se replie immédiatement.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Revenir sur la page NetSuite sans rafraîchir :
     - Le bouton HUD et le tiroir sont complètement désenregistrés.
     - Aucune écoute d'événements de scroll ou de redimensionnement ne persiste en mémoire.
- **Pass Criteria (Critères de succès)** :
  - Détection exhaustive des scripts sans impacter les performances de chargement de la page.
  - Zéro interférence avec les fonctions des Client Scripts natifs ou personnalisés.
  - Fonctionnement strictement en lecture seule.
- **Fail Signals (Signaux d'échec)** :
  - Ralentissement sensible du formulaire lors de l'ouverture du tiroir.
  - Blocage de la saisie sur les champs du formulaire d'enregistrement.
  - Erreurs CORS ou appels réseau rejetés.

## 6. Provenance, Inspirations & Crédits
### Propriété et nettoyage des panneaux
Chaque tiroir et panneau Workbench possède son état, sa session de document cible et sa séquence de lecture. Fermer, désactiver, changer de route ou remplacer l'iframe invalide les anciennes réponses, erreurs et blocs de finalisation ; une ancienne scope ne ferme pas le nouveau tiroir. Le service d'introspection ne fournit pas d'annulation réseau : ses réponses tardives sont ignorées.

La copie utilise le clipboard du document d'ouverture, avec annulation et attente bornée. L'état « Copied » exige une confirmation native sur les données toujours courantes ; les timers de ligne sont annulés au remplacement ou démontage.

- **Inspirations déclarées** : Conçu et développé en clean-room dans le cadre de la Vague 3 RaccoDeck pour simplifier le quotidien des développeurs SuiteScript et administrateurs NetSuite.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome respectant les standards de baux d'ancres, de couches d'overlay (`OVERLAY_LAYER.panel`) et de Shadow DOM de RaccoDeck. Zéro dépendance tierce.
