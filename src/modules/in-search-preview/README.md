# In Search Preview

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Lors de la conception ou de la modification de recherches sauvegardées (`/app/common/search/search.nl`), vérifier l'impact d'un changement de critère ou de colonne oblige à enregistrer la recherche ou à cliquer sur le bouton *Preview* natif, ce qui ouvre une nouvelle page et fait perdre le contexte d'édition. L'aller-retour constant entre l'éditeur et les résultats ralentit considérablement la productivité des administrateurs et consultants.
- **Solution RaccoDeck** : *In Search Preview* (qui intègre et consolide le mode fractionné `saved-search-split-view`) intègre un panneau de prévisualisation en direct directement au sein de l'éditeur de recherche. L'utilisateur peut tester ses critères en temps réel dans un panneau ancré en bas d'écran (*docked*) ou en affichage côte à côte (*split view*) redimensionnable, avec rafraîchissement au clavier (`Ctrl+P`) ou bascule rapide (`Ctrl+Shift+P`).
- **Architecture & Performance** :
  - **Isolation Shadow DOM & Baux d'ancrage** : Le panneau de prévisualisation est encapsulé dans une surface Shadow DOM avec z-index plafonné sous 99, garantissant une séparation complète avec les formulaires natifs de NetSuite.
  - **Délégation native sécurisée du Preview** : Le module délègue la soumission de prévisualisation au bouton natif de NetSuite sans jamais forcer d'enregistrement définitif (*Save*) de la recherche en base.
  - **Design Oracle Redwood & Accessibilité** : Commandes épurées, boutons et icônes vectorielles SVG natives (`search`, `columns`, `layout`, `refresh`, `close`), état de chargement ARIA (`aria-live="polite"`).

## 2. Personas Cibles
- **Consultant fonctionnel & Administrateur** : Création et ajustement rapide de critères et formules de recherche avec validation visuelle instantanée des résultats.
- **Développeur SuiteScript** : Test rapide des filtres de recherche et des colonnes de jointure avant d'intégrer le code dans un script.
- **Contrôleur de gestion & Finance** : Ajustement itératif des colonnes de synthèse et totaux pour les rapports financiers sans quitter l'écran d'édition.
- **Power User & Opérations** : Validation immédiate des listes d'articles ou de commandes générées par les filtres sans fermer l'éditeur.
- **Support & Maintenance** : Diagnostic rapide des critères défaillants ou incohérents rapportés par les utilisateurs.

## 3. Matrice de Compatibilité & Styles UI
| Environnement / Style | Statut | Comportement & Rendu |
| :--- | :---: | :--- |
| **Classic NetSuite** | ✅ Conforme | Intégration fluide au bas de l'éditeur `#div__body`, redimensionnement stable à la souris, préservation des onglets Classic. |
| **Oracle Redwood** | ✅ Conforme | Panneau moderne avec bordures Redwood, icônes vectorielles SVG, barre de redimensionnement discrète et lisible. |
| **Next / SuiteExperience** | ✅ Conforme | Prise en charge des conteneurs modernes et détection automatique des iframes imbriquées. |
| **Command Center** | ✅ Compatible | Raccourcis clavier universels `Ctrl+P` (rafraîchir l'aperçu) et `Ctrl+Shift+P` (afficher/masquer le panneau). |

## 4. Guide d'Utilisation
- **Activation & Configuration** :
  - Se rendre dans *Options > Modules > Search > In Search Preview*.
  - Activer le module.
  - Choisir le mode par défaut : `Docked` (panneau ancré en bas) ou `Split` (vue fractionnée côte à côte).
- **Workflow d'utilisation au quotidien** :
  1. Ouvrir une recherche sauvegardée en mode modification (`/app/common/search/search.nl?id=...`).
  2. Le panneau d'aperçu apparaît au bas de la page avec les boutons d'action : **Expand**, **Preview**, **Collapse**.
  3. Modifier un critère (ex: changer une date ou un statut) ou ajouter une colonne de résultats.
  4. Appuyer sur `Ctrl+P` ou cliquer sur **Preview** : le panneau charge instantanément les résultats dans l'iframe dédiée sans quitter l'éditeur.
  5. Ajuster la hauteur du panneau en faisant glisser la poignée de redimensionnement vers le haut ou vers le bas selon la quantité de données à visualiser.
  6. Pour masquer le panneau temporairement, appuyer sur `Ctrl+Shift+P` ou cliquer sur **Collapse**.

## 5. Architecture, Sécurité & Nettoyage (Zero-Leakage)
- **Sécurité & Non-persistance destructive** :
  - Le module n'exécute aucun appel `Save`. Les modifications de critères testées dans l'aperçu ne sont pas enregistrées en base tant que l'utilisateur ne clique pas sur le bouton natif **Save**.
  - La cible du formulaire est restaurée immédiatement après la soumission de prévisualisation pour ne pas altérer la soumission normale de NetSuite.
- **Nettoyage & Restauration (Cleanup)** :
  - Lors de la fermeture de la page ou de la désactivation du module, tous les écouteurs clavier et redimensionnements sont libérés.
  - La surface Shadow DOM et l'iframe de prévisualisation sont détruites immédiatement sans laisser d'orphelins dans le DOM.

## 6. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Prérequis** : Disposer d'une recherche sauvegardée existante en mode édition.

- **Scénario UAT-01 : Checklist "For Dummies" par Style UI (Aperçu en direct & Raccourcis)** :
  - `[Common]` Ouvrir la recherche sauvegardée en édition (`/app/common/search/search.nl?id=...`).
  - `[Common]` Vérifier la présence du panneau au bas du formulaire avec la poignée de redimensionnement et le bouton **Preview**.
  - `[Classic]` Sur le thème Classic, vérifier que le panneau ne masque pas les boutons d'action du bas de page ("Save", "Cancel").
  - `[Redwood]` Sur le thème Redwood, vérifier le lissage des bordures et la clarté des icônes SVG.
  - `[Next]` Dans l'environnement Next, vérifier l'adaptation fluide au conteneur principal.
  - `[Common]` Cliquer sur **Preview** ou appuyer sur `Ctrl+P` : vérifier le chargement de l'aperçu des résultats dans le panneau inférieur.
  - `[Common]` Faire glisser la poignée de redimensionnement vers le haut : vérifier que le panneau s'agrandit de manière fluide sans à-coup.
  - `[Common]` Appuyer sur `Ctrl+Shift+P` : vérifier que le panneau se replie instantanément.

- **Scénario UAT-02 : Désactivation et Restauration** :
  - `[Common]` Désactiver le module dans les options RaccoDeck : vérifier le retrait immédiat du panneau et le rétablissement de la disposition native standard de l'éditeur de recherche.

## 7. Provenance, Inspirations & Crédits
- Module développé par les contributeurs de RaccoDeck.
- Inspiré de l'outil *NetSuite Utils* de George Harrington et consolidant les capacités de `saved-search-split-view`.
- Standardisation d'architecture conforme aux baux d'ancres et au design system Oracle Redwood de RaccoDeck.
