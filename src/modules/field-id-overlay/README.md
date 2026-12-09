# Field ID Overlay

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Lors de la conception de scripts SuiteScript 2.1, de workflows ou de recherches sauvegardées, les développeurs et consultants doivent constamment identifier l'ID technique interne des champs (ex: `entity`, `trandate`, `custbody_custom_flag`). Dans NetSuite standard, obtenir cette information requiert de cliquer sur chaque libellé pour ouvrir une fenêtre popup d'aide ou d'inspecter manuellement le DOM HTML complexe avec les DevTools, ce qui casse le rythme de travail.
- **Solution RaccoDeck** : *Field ID Overlay* injecte des badges discrets, élégants et isolés (Shadow DOM) directement à côté des libellés de champs et des en-têtes de colonnes de sous-listes. Au survol et au clic, le module propose des raccourcis de copie multi-formats instantanés (`fieldId`, syntaxe SuiteScript 2.1 `getValue`, syntaxe `setValue` pré-remplie avec la valeur courante, payload JSON complet et lien Markdown de documentation).

## 2. Personas Cibles
- **Développeur SuiteScript** : Copie directe de la syntaxe SuiteScript 2.1 `record.getValue()` et `record.setValue()` avec typage et valeur courante.
- **Administrateur NetSuite** : Vérification immédiate des IDs personnalisés `custbody_*` et `custcol_*` lors de la configuration de formulaires.
- **Consultant Fonctionnel / ERP** : Rédaction des spécifications fonctionnelles et mapping d'intégration sans passer par les popups d'aide.
- **Support & Diagnostic Helpdesk** : Identification immédiate des champs problématiques lors du traitement des tickets d'assistance.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ View & Edit | Fonctionne aussi bien en consultation qu'en modification |
| **Interfaces NetSuite** | ✅ Redwood & Classic | Badges stylisés Redwood s'adaptant au thème actif |
| **Types d'enregistrements** | ✅ Standard & Custom | Compatible fiches entités, transactions, custom records |
| **Contexte de Frame** | ✅ Top Frame \| ⚠️ Sublist Iframes | Isolé sur chaque document avec bail de placement d'ancre |

## 4. Guide d'Utilisation
- **Activation & Options** :
  - Activer dans *Options > Modules > Record Viewing*.
  - Configurer le mode de visibilité :
    - `show_all` (par défaut) : Affiche une pastille d'ID discrète après chaque libellé de champ reconnu.
    - `shift_click_only` : N'affiche aucun badge permanent ; copie l'ID uniquement lors d'un `Shift+Click` ou `Alt+Click` sur le libellé.
    - `hide` : Masque les contrôles.
- **Raccourcis de Copie au Survol & Clic** :
  1. **Clic direct sur le badge** : Copie l'ID brut dans le presse-papiers (ex: `custbody_delivery_notes`).
  2. **Survol du badge** : Un menu contextuel Redwood s'ouvre avec 4 actions rapides :
     - Bouton `SS2.1` : Copie `record.getValue({ fieldId: 'custbody_delivery_notes' })`.
     - Raccourci `Shift+Alt+Click` ou bouton `setValue` : Copie `record.setValue({ fieldId: 'custbody_delivery_notes', value: "Valeur actuelle" })` pré-rempli avec la valeur courante du champ !
     - Bouton `{ }` (JSON) : Copie le snapshot JSON complet `{ "fieldId": "...", "label": "...", "value": "..." }`.
     - Bouton `[ ]` (Markdown) : Copie le lien Markdown prêt pour la documentation technique.
- **Inspecteur de Champs dans le Workbench** : Ouvrir le Workbench RaccoDeck pour rechercher et filtrer instantanément tous les champs de la page avec un bouton *Go* qui scrolle et met en surbrillance le champ ciblé.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Ancres d'identité et champs sémantiques (0.4.165)** : les badges, lignes du panneau, copies et actions *Go* utilisent le collecteur UI dédié. Une cellule native avec ID explicite reste une cible distincte dans chaque ligne/grille, même si un champ de formulaire porte le même ID. Sa valeur vient uniquement de cette cellule ou de son contrôle natif ; un en-tête n'emprunte aucune valeur. Le libellé vient d'un en-tête explicite unique de la même grille, sinon de l'ID technique. Les cellules d'identité seules n'entrent pas dans l'inventaire sémantique des champs de formulaire utilisé par Inspector/schema/Exporter. Les actions revalident l'élément et son identité courante, y compris avant le rafraîchissement différé des badges. La couverture reste celle des structures reconnues par l'adaptateur : les fixtures Classic/iframe ne qualifient ni un compte réel ni des composants JET inconnus.
- **Charge de placement (0.4.156, qualification locale)** : le module pilote les baux de badges via ses abonnements partagés et son rafraîchissement regroupé, sans observateur de document par badge. Les ancres déjà collectées sont revalidées directement dans le document courant ; elles ne sont pas recherchées à nouveau par un sélecteur global pour chaque badge. Le test dense à 123 champs vérifie les recherches DOM, les changements de style, le retrait et le remplacement des ancres. Cela ne démontre pas encore la résolution du gel signalé sur une vraie Saved Search ; garder le module désactivé dans le profil utilisateur jusqu'à la re-UAT du candidat installé.
- **Régression grille native (0.4.154)** : si l'ancre de champ est une cellule
  TD/TH, son badge reste à l'intérieur. Vérifier l'alignement en-têtes/valeurs,
  le défilement horizontal, la coexistence avec la numérotation/en-têtes fixes,
  puis le nettoyage sans rechargement. Cette correction ne qualifie pas les
  performances ni les autres profils NetSuite à elle seule.
- **Données de test anonymisées** : Utiliser une commande client de démo (`SO-TEST-001`) ou une fiche client (`ACME Corp`) en Sandbox.
- **Scénario UAT-01 : Flux Nominal sur Fiche Transaction (Happy Path)** :
  1. Ouvrir une commande en mode consultation ou modification.
  2. Vérifier que les badges Field ID apparaissent après les libellés natifs (ex: `Date`, `Customer`, `Memo`).
  3. Cliquer sur le badge du champ Memo : un toast Redwood confirme la copie de `memo`.
  4. Faire `Alt+Click` sur le badge : vérifier dans un éditeur que `record.getValue({ fieldId: 'memo' })` a été copié.
  5. Saisir du texte dans Memo (ex: `Test livraison`), puis faire `Shift+Alt+Click` sur le badge : vérifier que `record.setValue({ fieldId: 'memo', value: "Test livraison" })` a été copié avec la valeur exacte.
  6. Survoler une colonne de la sous-liste Articles (Items) : vérifier que le header affiche l'ID de colonne (ex: `item`, `quantity`, `rate`).
- **Scénario UAT-02 : Cas Limites & Erreurs (Edge Cases)** :
  1. Tester sur un champ sans valeur (vide) : `record.setValue` génère `value: ""` ou `value: null` proprement sans erreur JavaScript.
  2. Tester sur un champ de type case à cocher (booléen) : `record.setValue` génère `value: true` ou `value: false`.
  3. Tester sur un champ personnalisé `custbody_*` masqué ou désactivé : le badge ne génère pas de superposition anormale.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Revenir sur la page NetSuite sans recharger :
     - Tous les badges injectés sont immédiatement retirés du DOM.
     - Les gestionnaires d'événements de clic et de survol sont désenregistrés.
     - Les styles natifs des libellés NetSuite sont intacts.
- **Pass Criteria (Critères de succès)** :
  - Détection fiable des IDs standards et personnalisés.
  - Copie instantanée dans le presse-papiers avec toast de confirmation non intrusif.
  - Zéro décalage de formulaire ou soumission accidentelle de formulaire au clic.
- **Fail Signals (Signaux d'échec)** :
  - Déclenchement de la soumission du formulaire NetSuite lors d'un clic sur un badge.
  - Duplication de badges lors du changement de sous-onglet ou du redimensionnement.
  - Fuite de styles affectant la police ou la couleur des libellés NetSuite natifs.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par l'utilité historique des outils d'inspection NetSuite tels que *NetSuite Field Explorer* (Michal Kowalczyk) et *NetSuite Show Internal IDs* (burkybang / Adam Smith).
- **Gouvernance Clean-Room** : Réimplémentation TypeScript originale utilisant les baux de placement d'ancres standardisés de RaccoDeck, le système d'isolation Shadow DOM, et les standards visuels Redwood d'Oracle. Aucun code tiers propriétaire n'a été importé.
