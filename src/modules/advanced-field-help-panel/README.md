# Advanced Field Help Panel

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Le popup d'aide natif de NetSuite (accessible en cliquant sur le libellé d'un champ) ouvre une petite fenêtre modale lente, limitée à une simple description textuelle. Il n'affiche ni l'identifiant technique du champ (Script ID), ni son type de données interne, ni sa valeur brute stockée, ni les liens vers sa définition personnalisée (`custbody_*`, `custcol_*`), ni d'exemples de syntaxe SuiteScript. Les administrateurs et développeurs sont contraints d'ouvrir les DevTools du navigateur ou de naviguer dans les menus de personnalisation de NetSuite pour trouver ces métadonnées indispensables.
- **Solution RaccoDeck** : *Advanced Field Help Panel* transforme l'expérience d'inspection des champs en un centre d'analyse complet, réactif et élégant. Accessible depuis le Workbench ou directement sur la fiche d'enregistrement, il inspecte en temps réel jusqu'à 500 champs visibles, affiche leurs métadonnées techniques complètes (ID interne, Script ID, type, valeur brute, permissions, options de liste), fournit un générateur de snippets SuiteScript 2.1 en un clic (`record.getValue`, `record.setValue`, mode dynamique `getCurrentSublistValue`, requêtes SuiteQL), et résout automatiquement les liens vers les définitions natives de champs personnalisés.
- **Architecture & Performance** :
  - **Panneau Shadow DOM isolé & Baux d'ancres** : Le panneau est encapsulé dans une surface Shadow DOM protégée (`nsp-shadow-surface`), respectant scrupuleusement le plafond de z-index (< 99) sans aucune interférence CSS avec la page parente.
  - **Requêtes bornées & Sécurité anti-fuite** : La résolution des définitions de champs personnalisés utilise exclusivement des requêtes HTTPS sur la même origine, bornées à un cycle strict de 12 secondes et 1 Mo par réponse, avec un plafond de 2 requêtes maximum sans polling.
  - **Design Oracle Redwood & Accessibilité** : Rendu 100% conforme Redwood (onglets, cartes de code, boutons SVG vectoriels `copy`, `code`, `search`, `refresh`, `close`, notifications `aria-live="polite"` et support multilingue EN/FR).

## 2. Personas Cibles
- **Développeur SuiteScript** : Copie immédiate de la syntaxe SuiteScript 2.1 exacte (`getValue`, `setValue`, `getSublistValue`, `getCurrentSublistValue`) et requêtes SuiteQL pour accélérer les développements de Client Scripts, User Events et scripts Map/Reduce.
- **Administrateur NetSuite** : Inspection rapide des attributs techniques, contrôle des champs obligatoires/inactifs, et accès direct à la page de configuration du champ personnalisé sans chercher dans les listes.
- **Consultant Fonctionnel / ERP** : Rédaction des spécifications de mapping d'intégration et audit de cohérence des données stockées vs affichées.
- **Équipe Finance & Contrôle de gestion** : Vérification des valeurs sous-jacentes des champs calculés ou monétaires en cas d'écart de facturation.
- **Power User & Opérations** : Consultation des descriptions d'aide détaillées et des valeurs de listes déroulantes associées.
- **Support & Helpdesk NetSuite** : Diagnostic instantané des anomalies de saisie et vérification des permissions d'accès aux champs lors des incidents utilisateurs.

## 3. Matrice de Compatibilité & Styles UI
| Environnement / Style | Statut | Comportement & Rendu |
| :--- | :---: | :--- |
| **Classic NetSuite** | ✅ Conforme | Panneau d'inspection parfaitement calé, scrollbars natives respectées, typographie système lisible sans déborder du viewport. |
| **Oracle Redwood** | ✅ Conforme | Design system Redwood complet : bordures douces, cartes de code sombres avec bouton de copie SVG, onglets tabulés Redwood. |
| **Next / SuiteExperience** | ✅ Conforme | Prise en charge des contextes de page modernes et iframes encapsulées avec adaptation dynamique de la hauteur (max 680px). |
| **Command Center** | ✅ Compatible | Synchronisation bidirectionnelle avec le Workbench et la palette de recherche rapide de champs. |

## 4. Guide d'Utilisation
- **Activation & Configuration** :
  - Se rendre dans *Options > Modules > Record Viewing > Advanced Field Help Panel*.
  - Activer le module.
- **Workflow d'utilisation au quotidien** :
  1. Ouvrir un enregistrement NetSuite en consultation ou modification (ex: fiche client, facture ou commande).
  2. Ouvrir le panneau Advanced Field Help via le Workbench ou en cliquant sur le libellé d'un champ avec aide enrichie.
  3. Le panneau présente une disposition compacte et tabulée :
     - **Overview** : Identité du champ, label, Script ID, type technique, valeur actuelle et statut (obligatoire, désactivé).
     - **Help** : Texte d'aide natif extrait de NetSuite sans balisage parasite.
     - **Snippets (SuiteScript 2.1 & SuiteQL)** :
       - `record.getValue({ fieldId: '...' })`
       - `record.setValue({ fieldId: '...', value: ... })`
       - Si le champ appartient à une sous-liste : `record.getSublistValue(...)`, `record.setSublistValue(...)`, ainsi que les syntaxes en mode dynamique (`record.getCurrentSublistValue(...)` et `record.setCurrentSublistValue(...)`).
       - Requête SuiteQL pré-remplie `SELECT id, [fieldId] FROM [recordType] WHERE id = [id];`.
       - Bouton **Copier l'extrait** (*Copy snippet*) sur chaque carte avec confirmation visuelle immédiate.
     - **Options** : Liste complète des options pour les listes déroulantes et champs multisélection.
     - **Audit Diff** : Comparaison entre la valeur d'origine et la valeur courante modifiée dans le formulaire.
  4. Pour les champs personnalisés (`custbody_*`, `custcol_*`, `custrecord_*`), le module lance une résolution d'arrière-plan sécurisée pour afficher le lien direct **Open field definition**.

## 5. Architecture, Sécurité & Nettoyage (Zero-Leakage)

Le handler de clic natif utilise le constructeur HTML du document de contenu
actuellement accepté, vérifie son identité, sa connexion et son scope avant
d'inspecter le champ. Un clic du shell hôte ne peut pas emprunter un champ enfant
de même ID ; un ancien document ne conserve pas cette autorité après remplacement.
Ces gardes préservent le callback Help natif. La preuve cross-realm dépend des
fixtures réelles de navigateur ; HappyDOM peut partager les constructeurs.
Les écritures dans un iframe restent indisponibles via le transport actuel.

- **Sécurité des données & Intégrité** :
  - Le panneau est un outil en lecture seule (*read-only*). Il n'exécute aucune écriture en base, ne modifie pas les indicateurs obligatoires/désactivés du formulaire et ne contourne aucune règle de sécurité de rôle.
  - L'extracteur de texte d'aide natif rejette tout contenu supérieur à 3 000 caractères pour éviter l'ingestion accidentelle du squelette HTML de la page.
- **Garantie Zero-Leakage (Nettoyage)** :
  - **Fermeture & Raccourci Échap** : La fermeture du panneau (via bouton Close, touche Échap ou clic externe) annule immédiatement les requêtes réseau en cours via `AbortController` et libère les écouteurs d'événements.
  - **Désactivation du module** : La désactivation désalloue instantanément la racine Shadow DOM, purge le cache mémoire des relations et restitue l'état natif de la page sans laisser aucun nœud orphelin.

## 6. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Prérequis** : Disposer d'un compte Sandbox avec une commande client comportant des champs personnalisés et des lignes d'articles.

- **Scénario UAT-01 : Checklist "For Dummies" par Style UI (Inspection & Copie SuiteScript)** :
  - `[Common]` Ouvrir une commande client en mode consultation (`/app/accounting/transactions/salesord.nl?id=...`).
  - `[Common]` Ouvrir le panneau d'inspection Advanced Field Help depuis le Workbench pour le champ `entity` (Client).
  - `[Classic]` Sur le thème Classic, vérifier que le panneau s'ouvre dans les limites de l'écran sans chevaucher la barre de navigation NetSuite.
  - `[Redwood]` Sur le thème Redwood, vérifier le style épuré du panneau (coins arrondis, onglets Redwood, icônes vectorielles SVG `copy`, `code`, `close`).
  - `[Next]` Dans l'environnement Next/SuiteExperience, vérifier la fluidité du positionnement et l'absence de scrollbars doubles.
  - `[Common]` Cliquer sur l'onglet **Snippets** : vérifier la présence des blocs de code SuiteScript 2.1 (`getValue`, `setValue`, `getText`, `setText` et `SuiteQL Query`).
  - `[Common]` Cliquer sur le bouton **Copier** de l'extrait `getValue` : vérifier le toast Redwood "Copié !" et vérifier dans le presse-papiers le texte `record.getValue({ fieldId: 'entity' });`.
  - `[Common]` Sélectionner un champ de sous-liste (ex: colonne `item` dans Items) : vérifier la présence des snippets de sous-liste standard ET des snippets de mode dynamique (`record.getCurrentSublistValue` et `record.setCurrentSublistValue`).

- **Scénario UAT-02 : Résolution de champ personnalisé & Nettoyage** :
  - `[Common]` Inspecter un champ personnalisé (ex: `custbody_custom_notes`).
  - `[Common]` Constater que le module affiche la pastille technique et résout le lien vers la définition native NetSuite.
  - `[Common]` Fermer le panneau avec la touche Échap : vérifier que le panneau disparaît instantanément.
  - `[Common]` Désactiver le module dans les options : vérifier la disparition complète de la surface Shadow DOM et l'absence de toute fuite mémoire.

## 7. Provenance, Inspirations & Crédits
- Module développé et maintenu par l'équipe RaccoDeck.
- Inspiré des outils de développement SuiteScript et des besoins d'inspection rapide exprimés par la communauté d'administrateurs et consultants NetSuite.
- Standardisation d'architecture 100% vectorielle SVG conforme au design system Oracle Redwood de RaccoDeck.

Les setters du popup vérifient leur propriétaire, leur contrôle, le document,
la route, le rôle et le signal après l'attente de l'intention d'audit. Le receiver
one-shot vérifie encore page, contrôle et expiration après ses lectures natives.
Une confirmation native vide reste vide ; une valeur indisponible ou différente
de la demande ne constitue pas un succès. Un effet peut déjà avoir eu lieu avant
un échec de confirmation. Une finalisation d'audit non confirmée est distinguée
du résultat appliqué. Les champs embarqués dans un iframe restent inspectables,
mais leurs écritures sont indisponibles : le transport actuel ne démontre pas le
ciblage de ce frame. Les quatre écritures de ce module utilisent désormais
`fieldHelpScopedWrite` : bail local révocable, intention durable correspondante,
activation/exclusions et échéance absolue de cinq secondes. Le receiver vérifie
le marqueur possédé, la page, le contrôle, le rôle et le frame après ses attentes,
avant tout setter ou submit. Un marqueur page n'est ni credential ni preuve
cryptographique ; l'autorité reste extension-local. La confirmation View relit
le champ persisté, y compris vide ; aucun fallback n'est tenté après submission.
Une révocation après un effet ne l'annule pas. Ces preuves sont synthétiques,
sans qualification live ni qualification Firefox réelle. Les autres producteurs
des opérations legacy ne sont pas couverts par ce bail Field Help.

Le protocole Field Help utilise trois phases littérales : capture, execute et
release, avec la même intention et la même échéance totale de cinq secondes.
Le contenu capture d'abord la cible et les signatures de rôle/id/name/type.
Capture MAIN pose ensuite une primitive nonénumérable propre au bail ; seul MAIN
la relit. Aucun partage d'expando entre isolated world et MAIN n'est supposé.
Le contenu revalide son ancienne cible avant execute ; une copie DOM normale ne
porte pas la primitive native. View peut utiliser le node exact `fieldId_val`
lorsque son contrôle input n'existe pas. Les ancrages absents ou ambigus restent
indisponibles. Execute nettoie ses nodes exacts dans finally, même après une
révocation, un détachement ou une expiration. Release ne touche que sa primitive
encore possédée et ses attributs ; il ne déclenche aucun setter.
Une capture dont la réponse est perdue, suivie d'un détachement ou de l'expiration
avant execute/release, peut laisser une primitive inerte sur l'ancien node.
Cette limite de cleanup reste ouverte. Les marqueurs ne sont pas une preuve
cryptographique, et les tests synthétiques ne qualifient pas les mondes réels du
navigateur ni un compte NetSuite.
