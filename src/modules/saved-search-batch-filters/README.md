# Saved Search Batch Filters

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Sur les pages de résultats de recherches sauvegardées (`/app/common/search/savedsearchresults.nl` et `adhocsearchresults.nl`), chaque modification d'un filtre déroulant dans la zone `.uir-filters-body` déclenche immédiatement et automatiquement le rechargement complet de la page NetSuite via un gestionnaire `onchange` en ligne. Lorsqu'un utilisateur souhaite ajuster simultanément 3 ou 4 critères (par exemple : changer la période, le statut, la filiale et le commercial), il subit autant de rechargements consécutifs de plusieurs secondes, ce qui provoque des pertes de temps considérables et une expérience frustrante.
- **Solution RaccoDeck** : *Saved Search Batch Filters* intercepte élégamment les événements de changement sur les listes déroulantes de filtres natifs et suspend le rechargement immédiat. Il injecte un contrôle discret au design Oracle Redwood composé d'un bouton d'action principale **Appliquer les filtres** (*Apply filters*), d'un bouton d'annulation **Réinitialiser** (*Reset*) et d'un badge de statut dynamique. L'utilisateur peut ainsi ajuster plusieurs filtres à son rythme, puis valider l'ensemble en un seul clic ou annuler pour rétablir les valeurs initiales sans aucun rechargement.
- **Architecture & Performance** :
  - **Gestion propre du Shadow DOM & Baux d'ancres** : Le contrôle est encapsulé dans un Shadow DOM isolé via le bail de placement `createNetSuitePlacementLease` ancré sur `search.results`, sans injection de styles globaux et avec un z-index strictement borné (< 99).
  - **Préservation opacifiée des gestionnaires natifs** : Les gestionnaires `onchange` natifs de NetSuite sont conservés sous forme de données opaques de restauration. Le module n'évalue jamais de code texte arbitraire, n'injecte aucun script dans le monde MAIN et ne court-circuite pas la chaîne d'événements du navigateur.
  - **Design Oracle Redwood & Accessibilité** : Boutons primaires et secondaires 100% conformes Oracle Redwood avec icônes vectorielles SVG natives (`filter`, `refresh`), gestion d'état `aria-live="polite"`, conformité multilingue dynamique (EN/FR) et neutralité DOM absolue.

## 2. Personas Cibles
- **Consultant fonctionnel & Administrateur** : Analyse et comparaison rapide de jeux de données dans NetSuite sans subir de rechargements intempestifs lors du tri croisé.
- **Équipe Comptabilité & Finance** : Filtrage fluide des écritures comptables, factures impayées et balances âgées par filiale, statut et période en une seule passe.
- **Opérations & Logistique (Power User)** : Suivi et ajustement des commandes à expédier ou approvisionner par transporteur, entrepôt et date limite sans latence.
- **Support & Développeur SuiteScript** : Recette et vérification de requêtes de recherche sauvegardée avec bascule immédiate des filtres sans rafraîchissement d'en-tête.

## 3. Matrice de Compatibilité & Styles UI
| Environnement / Style | Statut | Comportement & Rendu |
| :--- | :---: | :--- |
| **Classic NetSuite** | ✅ Conforme | Contrôle inséré proprement à droite ou sous les filtres `.uir-filters-body`, typographie système et contraste lisible sur fond gris neutre. |
| **Oracle Redwood** | ✅ Conforme | Boutons Redwood arrondis (8px), pastille de statut subtile, icônes vectorielles SVG intégrées, espacement harmonieux (`var(--nsp-rds-space-sm)`). |
| **Next / SuiteExperience** | ✅ Conforme | Prise en charge des iframes encapsulées Classic dans le conteneur Next/JET avec détection automatique du document cible et repli sécurisé. |
| **Command Center** | ✅ Compatible | Accessible en mode de recherche interactif et synchronisé avec la palette de commandes. |

## 4. Guide d'Utilisation
- **Activation & Configuration** :
  - Se rendre dans *Options > Modules > Search > Saved Search Batch Filters*.
  - Activer le module. Aucun rechargement complexe n'est requis.
- **Workflow d'utilisation au quotidien** :
  1. Ouvrir une recherche sauvegardée affichant des filtres en haut des résultats (ex: `/app/common/search/savedsearchresults.nl?searchid=...`).
  2. Le panneau de contrôle RaccoDeck apparaît au niveau de la barre de filtres avec l'état initial : *Choisissez les valeurs des filtres, puis appliquez.* (*Choose filter values, then apply.*), bouton Appliquer désactivé.
  3. Modifier un ou plusieurs menus déroulants (ex: changer le statut de *All* à *Closed*, puis le commercial).
  4. Constater que la page ne se recharge **pas** immédiatement : le bouton **Appliquer les filtres** devient actif (avec l'icône SVG `filter`), le bouton **Réinitialiser** apparaît (avec l'icône SVG `refresh`), et le statut indique *Modifications des filtres en attente*.
  5. Deux choix s'offrent alors :
     - **Appliquer** : Cliquer sur **Appliquer les filtres**. Le module restaure temporairement le gestionnaire natif sur le dernier contrôle modifié et délègue la soumission standard à NetSuite. La page se recharge une unique fois avec l'ensemble des critères pris en compte.
     - **Annuler** : Cliquer sur **Réinitialiser**. Les menus déroulants reviennent instantanément à leurs sélections d'origine sans recharger la page, et le bouton Appliquer se désactive.

## 5. Architecture, Sécurité & Nettoyage (Zero-Leakage)
- **Sécurité d'exécution & Isolement** :
  - Le module fonctionne en environnement de contenu isolé (*isolated content script*) et ne requiert aucune exécution privilégiée dans le monde de la page NetSuite.
  - Seules les pages de résultats légitimes sur la même origine HTTPS (`savedsearchresults.nl` et `adhocsearchresults.nl`) sont traitées.
- **Garantie de non-altération (Zero-Leakage)** :
  - **Désactivation propre (Cleanup)** : Lors de la désactivation du module, de la fermeture de la page ou du déchargement de l'iframe, le bail d'ancrage est libéré, le Shadow DOM est détruit et tous les attributs `onchange` natifs d'origine sont intégralement restitués dans le DOM.
  - **Respect des gestionnaires tiers** : Les gestionnaires concurrents ou écouteurs d'événements déclarés par d'autres scripts continuent de recevoir les événements `change` standards qui bouillonnent dans le document.
  - **Aucune écriture destructive** : Le module ne modifie jamais la définition de la recherche en base, ne supprime aucun enregistrement et ne court-circuite aucune règle de sécurité NetSuite.

## 6. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Prérequis** : Disposer d'une recherche sauvegardée dans NetSuite comportant au moins deux filtres de résultats (ex: Statut et Commercial/Owner).

- **Scénario UAT-01 : Checklist "For Dummies" par Style UI (Filtrage par lot & Annulation)** :
  - `[Common]` Ouvrir la recherche sauvegardée de test (`/app/common/search/savedsearchresults.nl?searchid=...`).
  - `[Common]` Vérifier l'insertion du conteneur RaccoDeck à côté des filtres de recherche. Constater que le bouton **Appliquer les filtres** est présent mais désactivé (couleur grisée, icône SVG `filter`).
  - `[Classic]` Sur le thème Classic de NetSuite, vérifier que le conteneur s'aligne proprement avec le tableau des filtres natifs sans chevaucher les libellés.
  - `[Redwood]` Sur le thème Redwood, vérifier l'apparence moderne du bouton (coins arrondis 8px, bordure subtile, icône SVG Redwood native, badge de statut discret).
  - `[Next]` Dans l'enveloppe NextService, vérifier que le conteneur dans l'iframe Classic sous-jacente est correctement ancré sans scrollbar horizontale parasite.
  - `[Common]` Modifier le premier filtre déroulant (ex: passer Statut à *Fermé*) : vérifier que la page **ne se recharge pas**.
  - `[Common]` Constater que le bouton **Appliquer les filtres** devient actif et que le bouton **Réinitialiser** (icône SVG `refresh`) apparaît à ses côtés.
  - `[Common]` Modifier un deuxième filtre déroulant (ex: choisir un commercial) : la page ne se recharge toujours pas. Le statut affiche *Modifications des filtres en attente*.
  - `[Common]` Cliquer sur **Réinitialiser** : vérifier que les deux filtres reviennent instantanément à leurs valeurs initiales, que le bouton Appliquer redevient désactivé et que le bouton Réinitialiser disparaît.
  - `[Common]` Modifier à nouveau un filtre, puis cliquer sur **Appliquer les filtres** : vérifier que NetSuite exécute une seule requête de rechargement avec le filtre appliqué.

- **Scénario UAT-02 : Changement de langue & Nettoyage (Cleanup)** :
  - `[Common]` Modifier un filtre pour passer en état d'attente (bouton actif).
  - `[Common]` Basculer la langue de l'extension de l'anglais au français via les options ou la commande de langue : vérifier que le texte du bouton devient instantanément "Appliquer les filtres" et le statut "Modifications des filtres en attente", sans recharger la page ni perdre la sélection en cours.
  - `[Common]` Désactiver le module dans les options : vérifier que le conteneur RaccoDeck disparaît immédiatement du DOM et que les gestionnaires `onchange` natifs de NetSuite sont rétablis à l'identique.

## 7. Provenance, Inspirations & Crédits
- Module conçu et maintenu par les contributeurs de RaccoDeck.
- Inspiré des retours d'expérience et irritants formulés par la communauté d'utilisateurs et consultants NetSuite (Reddit r/Netsuite).
- Standardisation d'architecture conforme aux baux d'ancres et au design system Oracle Redwood de RaccoDeck.
