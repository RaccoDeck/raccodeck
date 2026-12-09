# Field Highlighter

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Les formulaires NetSuite complexes (commandes clients, fiches articles, devis, opportunités) comportent souvent plusieurs dizaines voire centaines de champs répartis sur de multiples sous-onglets. Retrouver un champ spécifique par son libellé fonctionnel ou son ID technique pour vérifier sa valeur actuelle oblige à faire défiler longuement la page ou à inspecter chaque bloc visuellement.
- **Solution RaccoDeck** : *Field Highlighter* indexe instantanément tous les champs visibles sur la page et met en surbrillance dynamique les éléments correspondants au fur et à mesure de la saisie (recherche par ID, libellé ou valeur). Un bouton **Go** scrolle automatiquement la page pour centrer le champ trouvé, et un export JSON permet de copier instantanément l'inventaire des champs matchés.
- **Architecture & Isolation** : Le panneau de contrôle est hébergé dans le Command Center. Les cibles exactes, propriétés inline (`outline`, `box-shadow`, `background-color`), priorités et marqueurs sont suivis jusqu'au nettoyage. Effacement, nouvelle recherche et désactivation restaurent uniquement les dernières valeurs encore possédées, sans modifier les valeurs de formulaire ni les changements externes.

## Documents et nettoyage

Recherche et surbrillance utilisent le document de contenu réel de l'adaptateur ; le panneau utilise son propre document. Une portée nettoie uniquement ses cibles, y compris dans une iframe retirée/remplacée, et ne retire pas la surbrillance d'un panneau plus récent dans un autre document. Les éléments portant un marqueur identique mais non suivis restent intacts. La baseline est recapturée après libération : une nouvelle mise en forme native n'est pas remplacée par l'ancienne. Les fixtures ne constituent pas une qualification live.

Depuis 0.4.165, la recherche UI réunit les champs sémantiques et les ancres
d'identité explicites des cellules natives. Plusieurs lignes ou grilles portant
le même ID restent des résultats distincts ; *Go* cible la cellule exacte ou son
propre contrôle, sans résoudre un autre champ de formulaire portant cet ID.
Une valeur de cellule n'est pas son libellé : seul un en-tête explicite unique
de la même grille fournit ce libellé, sinon l'ID technique est utilisé. Ces ancres
UI n'alimentent pas les champs de formulaire d'Inspector/schema/Exporter.
La reconnaissance de l'adaptateur reste obligatoire ; un JET inconnu ne devient
pas pris en charge. Depuis 0.4.168, le nettoyage retire l'attribut `style` vide
introduit sur une cible initialement sans attribut, seulement si les trois
propriétés appliquées (valeurs et priorités) et le marqueur sont encore possédés.
Un attribut vide préexistant, une propriété ajoutée ou modifiée par un autre
acteur et les effacements natifs concurrents sont conservés. La restauration
porte sur les propriétés suivies et la présence de l'attribut, sans promesse de
restitution octet pour octet de sa sérialisation.

## 2. Personas Cibles
- **Consultant Fonctionnel / ERP** : Localisation instantanée de champs lors d'ateliers de paramétrage ou de sessions de formation utilisateur.
- **Support & Helpdesk NetSuite** : Repérage immédiat des champs en erreur ou requis lors de l'assistance à distance.
- **Développeur SuiteScript** : Vérification rapide de la présence et de la valeur d'un champ personnalisé sur un formulaire complexe.
- **Administrateur NetSuite** : Audit visuel de la disposition des champs sur différentes versions de formulaires personnalisés.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes de formulaire** | ✅ View & Edit | Fonctionne aussi bien en consultation qu'en modification |
| **Interfaces NetSuite** | Structures reconnues par l'adaptateur | Classic, structures Redwood reconnues et Classic embarqué ; JET inconnu non qualifié |
| **Styles de surbrillance** | ✅ 4 profils de couleur | Review yellow, Warning rose, Validation teal, High contrast |
| **Nettoyage des styles** | Propriétés encore possédées | Restaure valeurs et priorités ; retire seulement l'attribut vide introduit et encore possédé, conserve les attributs préexistants et changements concurrents |

## 4. Guide d'Utilisation
- **Activation & Réglages** :
  - Activer *Field Highlighter* dans *Options > Modules > UI Enhancements*.
  - Choisir la palette de couleur préférée dans les réglages du module (`Review yellow`, `Warning rose`, `Validation teal`, `High contrast`).
- **Utilisation en cours de navigation** :
  1. Ouvrir un enregistrement NetSuite (ex: Commande client, Fiche contact).
  2. Lancer le Command Center (`Ctrl+Maj+P`) et sélectionner **Field Highlighter**.
  3. Saisir du texte dans la zone de recherche (ex: `custbody`, `memo`, `date`, `USD`) :
     - Les champs correspondants sont immédiatement illuminés sur la page NetSuite en arrière-plan.
     - Le tableau du panneau liste tous les résultats trouvés avec leur type, ID et valeur courante.
  4. Cliquer sur **Go** sur une ligne de résultat pour faire défiler automatiquement la page jusqu'au champ ciblé.
  5. Cliquer sur **Copy matches JSON** pour copier le jeu de données pour documentation.
  6. Cliquer sur **Clear highlights** pour retirer toutes les surbrillances et rétablir l'affichage standard.

## 5. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Données de test anonymisées** : Utiliser une commande client standard (`SO-TEST-001`) ou une fiche entité en Sandbox.
- **Scénario UAT-01 : Checklist "For Dummies" par Style UI** :
  - `[Common]` Ouvrir la fiche d'enregistrement de test dans NetSuite.
  - `[Common]` Ouvrir le Command Center (`Ctrl+Maj+P`) et sélectionner "Field Highlighter".
  - `[Classic]` Sur l'interface Classic, saisir `entity` dans la recherche : vérifier que le champ Client (`entity`) est mis en surbrillance avec le halo de couleur configuré.
  - `[Redwood]` Sur l'interface Redwood d'Oracle, vérifier que les conteneurs de champs Redwood (ex: `.uir-field-wrapper`, champs JET) reçoivent la surbrillance sans écraser la typographie native.
  - `[Next]` Vérifier le contenu réellement reconnu par l'adaptateur (ex. Classic embarqué) ; un conteneur JET inconnu (`oj-form-layout`) seul ne constitue pas une prise en charge et ne doit pas être forcé.
  - `[Command Center]` Cliquer sur "Go" sur un champ situé en bas de page : vérifier que la page défile de manière fluide jusqu'au champ.
  - `[Command Center]` Cliquer sur "Clear highlights" : vérifier que tous les halos de couleur disparaissent instantanément.
  - `[Command Center]` Cliquer sur "Copy matches JSON" : coller dans un éditeur et vérifier la structure JSON `{ "id": "...", "label": "...", "value": "..." }`.
- **Scénario UAT-02 : Profils de Couleur & Cas Limites (Edge Cases)** :
  - `[Common]` Changer le profil de couleur vers `Warning rose` dans les Options : vérifier que les nouvelles surbrillances adoptent la nuance rosée.
  - `[Common]` Tester la recherche sur un texte inexistant (ex: `xyz999invalid`) : vérifier que la liste de résultats affiche "No matching fields" sans erreur console.
  - `[Common]` Tester sur un champ avec une valeur vide : vérifier que la ligne affiche un tiret ou une valeur vide sans lever d'exception.
- **Scénario UAT-03 : Cycle de Vie & Zero-Leakage** :
  - `[Common]` Fermer le panneau puis désactiver le module dans les Options de RaccoDeck :
    - Les propriétés inline encore possédées retrouvent leur valeur et priorité initiales.
    - Une cible initialement sans attribut `style` retrouve cette absence si la surbrillance est encore possédée ; un attribut vide préexistant reste présent.
    - Un style ajouté, remplacé ou effacé par un autre acteur pendant la surbrillance est conservé.
- **Pass Criteria (Critères de succès)** :
  - Détection des libellés et IDs exposés par les structures reconnues dans le document de contenu.
  - Défilement fluide vers le champ sélectionné via le bouton **Go**.
  - Restauration des propriétés de style encore possédées à l'effacement, sans écraser les changements externes.
- **Fail Signals (Signaux d'échec)** :
  - Halos colorés qui persistent sur la page après fermeture ou désactivation.
  - Modification non désirée de la valeur d'un champ NetSuite.
  - Déclenchement inattendu d'événements de validation de formulaire.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par la richesse fonctionnelle des utilitaires *Show NetSuite Field IDs*, *NetSuite Field ID Helper* et *ZooKeeper*.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript originale de RaccoDeck avec suivi des styles possédés et nettoyage des cibles exactes.
