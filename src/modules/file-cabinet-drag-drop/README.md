# File Cabinet Drag & Drop

Seamless native drag-and-drop file upload zone for NetSuite File Cabinet and transaction record attachments.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, attacher un fichier ou téléverser un document dans le File Cabinet impose traditionnellement un parcours fastidieux :
- L'utilisateur doit cliquer sur *Nouveau fichier*, ouvrir une boîte de dialogue système, parcourir son disque, valider, puis attendre le rechargement de la page.
- Sur les transactions (commandes, factures, devis), l'absence de zone de glisser-déposer native ralentit considérablement la saisie des gestionnaires et comptables.
- Le risque d'écraser des fichiers existants ou de téléverser dans un mauvais répertoire est élevé sans prévisualisation immédiate.

### Solution RaccoDeck
Le module `file-cabinet-drag-drop` ajoute une zone de dépôt fluide et réactive :
- **Glisser-déposer direct (Drag & Drop)** : déposez un ou plusieurs fichiers depuis votre bureau directement sur la page NetSuite.
- **Indicateur visuel Redwood d'accroche** : mise en surbrillance automatique de la zone de réception avec halo Redwood doux lors du survol d'un fichier.
- **Contrôle de taille et d'extension pré-téléversement** : validation locale pour prévenir le rejet par les plafonds de taille de NetSuite.
- **Zero-Leakage & Respect z-index** : zone de drag-and-drop confinée sous z-index < 99, 100% SVG Redwood, libération intégrale des écouteurs au démontage.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Téléversement rapide de scripts `.js` et bibliothèques dans `SuiteScripts` | Suppression de 5 étapes de clics par fichier téléversé |
| **Admin** | Déploiement de certificats, images et feuilles de style | Confort opérationnel décuplé lors des configurations |
| **Consultant** | Importation de jeux de données et modèles de paramétrage | Rapidité d'exécution lors des ateliers de recette |
| **Finance** | Rattachement immédiat des bons de commande scannés et factures fournisseurs | Gain de 30 secondes par transaction traitée |
| **Power-User** | Archivage des contrats et bons de livraison signés | Expérience utilisateur moderne et intuitive |
| **Support** | Ajout de captures d'écran et logs d'anomalies sur les fiches de support | Téléversement direct sans passage par les menus natifs |

---

## 3. Guide d'Utilisation & Workflow

1. **Activation sur une page éligible** : naviguer sur une page de transaction (ex: commande client) ou dans le File Cabinet.
2. **Glisser un document** : saisir un fichier sur votre bureau et le faire glisser au-dessus de la fenêtre du navigateur.
3. **Survol de la zone de dépôt** :
   - Observer l'apparition du halo visuel Redwood indiquant la zone de réception active.
4. **Dépôt du fichier** :
   - Relâcher le fichier : l'indicateur de chargement s'anime pendant le transfert.
   - Une notification de succès confirme le bon rattachement du document.
5. **Désactivation & Nettoyage** :
   - À la fermeture de la page, tous les écouteurs de drag & drop sont automatiquement nettoyés.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Écouteurs d'événements** : écouteurs `dragover`, `dragenter`, `dragleave` et `drop` attachés avec `preventDefault()` maîtrisé.
- **Budgets de ressources** :
  - **Requêtes réseau** : bornées aux seuls fichiers explicitement déposés par l'utilisateur.
  - **Nettoyage automatique** : à la désactivation du module (`onDisable`), tous les écouteurs d'événements sont retirés pour éliminer tout risque de fuite mémoire.
- **Conformité visuelle** : 100% SVG Redwood (`upload`, `check`, `close`). Zéro émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer vers une commande client sous interface Classic : `/app/accounting/transactions/salesord.nl?id=...`.
2. Glisser un fichier PDF au-dessus de l'écran : vérifier que la zone de dépôt apparaît sans décaler les champs de saisie.

### [Redwood] — Interface Moderne Oracle Redwood
1. Accéder à un enregistrement sous thème Redwood.
2. Glisser un fichier : constater l'effet de halo aux couleurs Redwood (`#0369a1` avec bordure pointillée douce).

### [Next] — Interface SuiteExperience / Next
1. Tester le glisser-déposer sous le portail Next.
2. Vérifier que la zone de dépôt ne déborde pas des conteneurs de page et que l'événement `drop` n'entraîne pas l'ouverture brute du fichier par le navigateur.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Déposer un fichier : vérifier que la notification visuelle indique clairement le nom du fichier attaché.

### [Common] — Essais Fonctionnels Transversaux
1. **Validation d'abandon** : glisser un fichier puis le ressortir de la fenêtre sans le lâcher : vérifier la disparition immédiate du halo visuel.
2. **Zero-Leakage** : désactiver le module : s'assurer que le glisser-déposer de fichiers reprend son comportement natif standard.
