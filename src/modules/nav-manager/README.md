# Navigation Manager

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : La barre de navigation principale de NetSuite est encombrée de menus déroulants denses et profonds (Transactions, Rapports, Listes, Personnalisation, Configuration). Pour un contrôleur financier, un développeur ou un opérateur de saisie, naviguer dans 4 niveaux de sous-menus plusieurs dizaines de fois par jour pour atteindre les mêmes écrans engendre une charge cognitive inutile et des pertes de temps considérables.
- **Solution RaccoDeck** : *Navigation Manager* permet de restructurer, filtrer et épingler les menus de navigation NetSuite selon des profils métiers prédéfinis (*Developer*, *Finance*, *Minimal*, *Custom*). Il offre un champ de filtrage instantané pour retrouver n'importe quelle entrée de menu en quelques frappes de touches et permet de masquer les rubriques inutiles au quotidien.

## 2. Personas Cibles
- **Finance & Comptabilité** : Mise en avant directe des écritures comptables, facturation, réconciliations et rapports financiers ; masquage des menus techniques de développement.
- **Développeur SuiteScript** : Accès direct aux menus *Customization*, scripts, déploiements, enregistrements personnalisés et logs d'exécution.
- **Power User / Opérations** : Réduction de l'encombrement visuel et navigation ultra-rapide vers les flux de saisie quotidiens.
- **Consultant Fonctionnel / ERP** : Bascule instantanée entre profils lors des ateliers de formation ou de cadrage métier.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ Global NetSuite | S'applique sur l'en-tête global de navigation de toutes les pages NetSuite |
| **Interfaces NetSuite** | ✅ Redwood & Classic | S'adapte au bandeau supérieur Redwood (Oracle UI) et au thème Classique |
| **Types d'enregistrements** | ✅ Indépendant | Actif sur l'ensemble de l'instance NetSuite |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Géré exclusivement sur le shell principal |

## 4. Guide d'Utilisation
- **Activation & Choix du Profil Métier** :
  1. Ouvrir *Options > Modules > Navigation & Session > Navigation Manager*.
  2. Sélectionner un profil métier prédéfini (*Preset*) :
     - **Finance** : Priorise *Transactions*, *Reports*, *Billing*, et masque la personnalisation technique.
     - **Developer** : Place *Customization*, *SuiteScripts*, *Deployments* et *Custom Records* au premier plan.
     - **Minimal** : Ne conserve que les 4 rubriques essentielles pour une concentration maximale.
     - **Custom** : Permet la réorganisation manuelle sur-mesure.
- **Filtrage Instantané des Menus** :
  1. Cliquer sur l'icône de recherche intégrée dans la barre de navigation ou utiliser la palette de raccourci.
  2. Saisir le début d'un nom de menu (ex: `journaux`, `script`, `rapprochement`, `balance`).
  3. Les entrées correspondantes apparaissent immédiatement en surbrillance avec leur arborescence complète pour un clic direct.
- **Localisation Bilingue** : Le module reconnaît les intitulés en français et en anglais selon la langue active du centre de rôle NetSuite.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser n'importe quel centre de rôle standard sur un compte NetSuite Sandbox ou Demo.
- **Scénario UAT-01 : Application du Preset Finance (Happy Path)** :
  1. Activer le module et sélectionner le preset *Finance* dans les Options.
  2. Revenir sur NetSuite et rafraîchir :
     - Constater que la barre de menu affiche en priorité les onglets comptables et financiers.
     - Constater que les onglets techniques avancés de développement sont repliés ou masqués.
  3. Utiliser le filtre rapide de menu : taper `balance` -> vérifier que le menu *Rapports > Financier > Balance générale* est immédiatement accessible en 1 clic.
- **Scénario UAT-02 : Bascule sur le Preset Developer (Edge Cases)** :
  1. Modifier le réglage pour sélectionner le preset *Developer*.
  2. Revenir sur NetSuite :
     - Les rubriques *Customization*, *Script Deployments*, *Custom Records* sont désormais mises en avant dans la barre principale.
  3. Taper `logs` dans le filtre : l'accès aux logs d'exécution est proposé directement.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Rafraîchir la page NetSuite :
     - La barre de navigation supérieure native de NetSuite retrouve son ordre et son affichage d'origine à 100%.
     - Aucun décalage de z-index ni menu flottant résiduel n'est visible.
- **Pass Criteria (Critères de succès)** :
  - Réorganisation fluide sans cassure visuelle du bandeau Redwood.
  - Conservation de tous les liens profonds natifs sans erreur de redirection 404.
  - Restauration parfaite de l'agencement d'origine dès la désactivation.
- **Fail Signals (Signaux d'échec)** :
  - Disparition complète de la barre de menu ou menus déroulants non cliquables.
  - Décalage sous les bannières d'environnement (ex: Sandbox / Release Preview).
  - Blocage des clics sur les notifications ou le profil utilisateur.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par les concepts de navigation rationalisée issus des extensions *NS Project Nav* et *Quick Access for NetSuite*.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome respectant les standards de conception Oracle Redwood et l'isolation CSS de RaccoDeck. Zéro dépendance tierce.
