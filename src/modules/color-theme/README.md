# Color Theme

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Les utilisateurs de NetSuite passent 8 à 10 heures par jour sur l'application dans des environnements visuels monochromes, rigides et souvent agressifs pour les yeux (thème blanc éblouissant sans mode sombre natif officiel complet). De plus, distinguer visuellement un compte de Production d'un compte Sandbox, Release Preview ou Dev est critique pour éviter des saisies d'écritures ou des tests destructifs en Production.
- **Solution RaccoDeck** : *Color Theme* offre une gestion avancée et élégante des thèmes visuels pour NetSuite. Il propose un sélecteur d'en-tête instantané pour basculer entre le mode Sombre (*Dark Mode*) et le mode Clair (*Light Mode*), une bibliothèque de 12 palettes soignées (Graphite, Marine, Emerald, Sunset, etc.), un éditeur Theme Studio dans les options pour personnaliser les couleurs token par token, et un indicateur clair d'environnement pour sécuriser les opérations quotidiennes.
- **Architecture & Performance** :
  - **Exception déclarée de style document** : Pour thématiser fidèlement l'interface native de NetSuite, le module injecte des variables CSS natives scoped (`--nsp-rds-*`) dans le document racine et ses iframes immédiates sans décalage de layout.
  - **Chargement précoce (Anti-Flicker Early CSS)** : Application anticipée du thème dès le début du cycle de navigation pour éliminer le flash blanc désagréable (*flash of unstyled content*).
  - **Isolation des contrôles** : Contrôles d'en-tête intégrés dans un Shadow DOM ; les styles du document sont une exception explicite de ce module. Le nettoyage et la coexistence doivent être vérifiés pour chaque profil de page.

## 2. Personas Cibles
- **Consultant fonctionnel & Administrateur** : Différenciation visuelle immédiate entre Sandbox et Production pour éviter les erreurs de manipulation lors des déploiements.
- **Développeur SuiteScript** : Confort visuel prolongé grâce au Dark Mode pendant les sessions intensives de dev et de debug dans le Script Debugger.
- **Équipe Comptabilité & Finance** : Réduction de la fatigue oculaire lors des clôtures mensuelles et de la revue de grands livres ou balances âgées.
- **Power User & Opérations** : Personnalisation de l'espace de travail ; la lisibilité dépend des couleurs et des composants effectivement rendus.
- **Support & Helpdesk** : Identification immédiate de l'environnement client lors des sessions de partage d'écran d'assistance.

## 3. Matrice de Compatibilité & Styles UI
| Environnement / Style | Statut | Comportement & Rendu |
| :--- | :---: | :--- |
| **Classic NetSuite** | Qualification par profil requise | Sélecteurs natifs et palettes présents ; les tests DOM locaux ne prouvent pas la lisibilité de toutes les pages. |
| **Oracle Redwood** | Qualification par profil requise | Sélecteurs Redwood présents ; chaque composant JET, état et peinture prioritaire demande une mesure du rendu réel. |
| **Next / SuiteExperience** | Qualification par profil requise | Le document de contenu résolu par l'adapter est couvert localement ; les topologies d'iframes et la navigation restent à qualifier. |
| **Command Center** | Qualification par surface requise | Les contrôles de configuration et leur intégration demandent leurs propres preuves de navigateur. |

Ces limites documentaires ne modifient pas les déclarations du manifeste. Les
fixtures DOM, calculs de contraste et captures synthétiques concernent seulement
leur source, navigateur, palette, composants et états exacts ; ils ne constituent
pas une qualification de l'extension installée ou d'un compte NetSuite.

## 4. Guide d'Utilisation
- **Activation & Configuration** :
  - Se rendre dans *Options > Modules > Interface > Color Theme*.
  - Activer le module.
  - Choisir le mode par défaut : `Système` (suit la préférence de l'OS), `Sombre` ou `Clair`.
  - Choisir la palette par défaut (ex: `Graphite`, `Ocean Blue`, `Forest Green`, etc.).
- **Utilisation au quotidien** :
  1. En haut à droite de l'en-tête NetSuite (près du sélecteur de rôle ou du menu utilisateur), le commutateur RaccoDeck affiche le mode actif.
  2. Cliquer sur l'icône Soleil/Lune pour basculer instantanément entre le mode Clair et le mode Sombre sans recharger la page.
  3. Pour changer de palette, ouvrir les Options de RaccoDeck ou le Workbench pour sélectionner une autre nuance.

## 5. Architecture, Sécurité & Nettoyage (Zero-Leakage)
- **Sécurité & Non-interférence** :
  - Le module ne modifie aucune donnée métier, n'intercepte aucun formulaire de transaction et n'altère pas les scripts client NetSuite.
  - Les styles injectés n'utilisent aucun sélecteur destructif global et respectent l'isolation Shadow DOM pour les contrôles de RaccoDeck.
- **Nettoyage complet (Cleanup)** :
  - La désactivation du module retire immédiatement tous les éléments `<style id="nsp-color-theme">` injectés dans le document principal et les iframes.
  - L'observateur DOM est déconnecté et les classes de thème sont purgées du nœud racine `<html>`.

## 6. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Prérequis** : Disposer d'une session NetSuite ouverte sur n'importe quelle page standard (ex: Tableau de bord ou Fiche Client).

- **Scénario UAT-01 : Checklist "For Dummies" par Style UI (Bascule Dark/Light & Rendu)** :
  - `[Common]` Ouvrir la page d'accueil ou un enregistrement NetSuite.
  - `[Common]` Vérifier la présence du commutateur de thème discret dans l'en-tête NetSuite.
  - `[Classic]` Sur le thème Classic, basculer en mode Sombre : vérifier que les en-têtes de tableau et le fond passent en tons sombres lisibles sans masquer le texte des boutons natifs.
  - `[Redwood]` Sur le thème Redwood, vérifier l'adaptation élégante des cartes Redwood, de la barre latérale et des formulaires avec les tokens sombres.
  - `[Next]` Dans l'environnement Next/SuiteExperience, vérifier que les iframes de contenu adoptent le thème sombre sans décalage visuel.
  - `[Common]` Cliquer à nouveau sur le commutateur pour revenir en mode Clair : constater le retour immédiat aux couleurs claires sans rechargement.

- **Scénario UAT-02 : Nettoyage et Désactivation** :
  - `[Common]` Activer le mode Sombre.
  - `[Common]` Désactiver le module Color Theme dans les options RaccoDeck : vérifier le rétablissement instantané du style natif NetSuite et la suppression propre du nœud de style.

## 7. Provenance, Inspirations & Crédits
La couche de colonnes des sous-listes modifie seulement `background-color`
avec le token de surface courant ; les déclarations natives, leurs priorités,
les images et les valeurs de formulaires sont préservées. Cette couche seule
ne garantit pas le contraste lorsqu'une peinture native prioritaire gagne.
Fixed Sublist Headers peut alors corriger séparément le texte de ses cellules
possédées, à partir du fond solide réellement mesuré et du token de texte actif.
Les images et effets restent de lisibilité inconnue ; les liens et contrôles
natifs demandent leurs propres mesures. Les tests DOM et les calculs ne
qualifient ni l'extension installée ni toutes les interfaces NetSuite.

- Module développé par les mainteneurs de RaccoDeck.
- Inspiré des extensions de personnalisation de style et des retours de la communauté Reddit r/Netsuite demandant un mode sombre pour soulager la vue.
- Le seuil local de 4,5:1 sert à vérifier certains couples texte/fond solide
  mesurés. Il ne démontre aucune conformité globale WCAG 2.1 AA : liens,
  contrôles, images, effets et états interactifs demandent des preuves distinctes.
