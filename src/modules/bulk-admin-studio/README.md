# Bulk Admin Studio

## Intention et Problème Résolu
Les administrateurs et consultants NetSuite doivent fréquemment effectuer des mises à jour ciblées en masse (par exemple corriger la valeur d'un champ personnalisé sur 50 transactions ou supprimer une série de fiches de test après une recette UAT). Historiquement, ces opérations imposent soit de créer un script temporaire (Scheduled Script ou Suitelet), soit de configurer un import CSV fastidieux avec les risques d'écrasement involontaire que cela comporte.

**Bulk Admin Studio** résout ce besoin d'administration rapide et contrôlée en fournissant un environnement interactif dans le Workbench RaccoDeck pour lancer des lots explicites de mutations `submitFields` ou de suppressions sécurisées par marqueur jetable (`disposable marker delete`). Le module intègre des garde-fous stricts : mode simulation (Dry-Run), déduplication, verrouillage par empreinte cryptographique (manifest hash reservation latch), limitation à 100 enregistrements par lot, et traçabilité d'audit pérenne.

---

## Personas Cibles
- **Développeur SuiteScript (`developer`)** : Répare des données de test ou ajuste des configurations de modules sans mobiliser d'environnements de déploiement lourds.
- **Administrateur NetSuite (`admin`)** : Exécute des maintenances de données en production avec validation préalable en mode simulation (Dry-Run) et journal d'audit complet.
- **Consultant NetSuite (`consultant`)** : Nettoie les enregistrements de démonstration créés lors des ateliers clients en s'assurant de la présence du marqueur de suppression.
- **Équipe Comptable & Finance (`finance`)** : Valide les propositions de corrections de champs de reporting avant transmission à l'administrateur.
- **Power User & Opérations (`power-user`)** : Consulte les résultats d'exécution et prépare les listes de lignes à modifier selon les règles métiers.
- **Support Technique (`support`)** : Corrige des anomalies de données isolées signalées par les utilisateurs finaux sans intervention directe en base SQL.

---

## Guide d'Utilisation et Workflows

### 1. Accès et Préparation du Lot
1. Ouvrir le **Workbench RaccoDeck** depuis la Command Palette (`Ctrl+Shift+K` ou `Cmd+Shift+K`) ou le volet latéral.
2. Sélectionner **Bulk Admin Studio**.
3. Renseigner le type d'enregistrement cible (`recordType`, ex: `customrecord_nsp_uat` ou `customer`).
4. Saisir les lignes au format délimité (virgule, tabulation ou pipe `|`) :
   - **Mode Mise à jour (`submitFields`)** : `recordId,fieldId,beforeValue,afterValue`
   - **Mode Suppression (`delete`)** : `recordId,markerFieldId,markerValue` (exige un marqueur explicite pour prévenir toute suppression accidentelle).

### 2. Validation en Mode Simulation (Dry-Run)
- Cliquer sur **Run Dry-Run**.
- Le système interroge les enregistrements cibles en lecture seule pour vérifier que la valeur actuelle (`beforeValue`) ou le marqueur (`markerValue`) correspond strictement aux données en base.
- Un rapport de conformité s'affiche en temps réel sans appliquer la moindre modification.

### 3. Exécution Sécurisée du Lot (Execute Batch)
- Cocher ou décocher l'option **Stop on Error** (arrêt immédiat en cas d'échec sur une ligne, actif par défaut).
- Cliquer sur **Execute Batch**.
- Une empreinte unique (hash) du manifeste est calculée et verrouillée dans le latch anti-doublon (maximum 32 réservations simultanées).
- L'opération est transmise au runner de page (`page-write-runner`), et chaque résultat par ligne est tracé dans la table d'audit.

---

## Protocole de Recette UAT (Multi-Style Checklists for Dummies)

### [Classic] — NetSuite Classic UI
- [ ] Lancer la palette et ouvrir le panneau Bulk Admin Studio dans une interface Classic.
- [ ] Vérifier que le panneau s'insère proprement dans le Workbench sans briser la navigation supérieure.
- [ ] Saisir un lot d'exemple de 3 lignes : exécuter un Dry-Run et confirmer le statut vert pour chaque ligne correspondante.
- [ ] Vérifier qu'une tentative avec un `beforeValue` erroné signale une discordance sans bloquer l'interface.

### [Redwood] — Oracle Redwood Experience
- [ ] Accéder au studio sous l'interface Oracle Redwood.
- [ ] Vérifier que les composants de formulaires (champs de saisie, tableaux de résultats, boutons d'action) adoptent le design system Redwood (typographies, espacements, palettes neutres).
- [ ] Constater la lisibilité des badges de statut (Succès, Avertissement, Erreur) en accord avec le thème sombre/clair actif.

### [Next] — Next Experience & Iframe Wrapper
- [ ] Ouvrir Bulk Admin Studio sous l'environnement Next Experience.
- [ ] Vérifier que le dispatcher de commandes cible le document principal de manière transparente sans perte de contexte de session.
- [ ] Simuler une mise à jour d'un champ personnalisé et s'assurer que le rechargement de page ou la navigation SPA reflète la modification.

### [Command Center] — Intégration Palette & RaccoDeck
- [ ] Déclencher Bulk Admin Studio directement par commande vocale ou saisie rapide dans la Command Palette.
- [ ] Vérifier que la fermeture (`Escape`) et la réouverture conservent l'état du lot en cours d'édition (pas d'effacement inopiné des données saisies).
- [ ] Vérifier le bouton de copie du manifeste : les informations d'audit sont copiées dans le presse-papier au format JSON structuré.

### [Common] — Sécurité, Robustesse & Zéro Risque
- [ ] Respect absolu de l'isolation : aucune exécution de mutation sans clic explicite sur **Execute Batch**.
- [ ] Protection anti-doublon : tenter de cliquer deux fois rapidement sur le bouton d'exécution, le verrouillage empêche l'envoi concurrent.
- [ ] Zéro emoji : 100% icônes vectorielles SVG Redwood issues du catalogue central (`createSvgIcon`).
- [ ] Z-index maîtrisé (< 99) évitant tout conflit avec les alertes système NetSuite.

---

## Nettoyage et Zéro-Leakage (Zero-Leakage & Teardown Protocol)
Le module garantit une neutralité totale du cycle de vie :
- **Fermeture / Désactivation (`onDisable`)** :
  - Annulation immédiate des requêtes de vérification en attente.
  - Libération des verrous de hachage du latch d'exécution.
  - Destruction propre du Shadow DOM du panneau Workbench sans orphelin dans le DOM hôte.
  - Suppression de tous les écouteurs d'événements clavier et souris rattachés à la fenêtre.
- **Résilience mémoire** :
  - Purge des tampons de texte volumineux (aucun stockage persistant de données sensibles hors de la session active).

---

## Maintenance et Provenance
- **Mainteneur principal** : the project owner.
- **Inspirations déclarées** : *Bulk Admin Studio clean-room implementation*, respectant les standards de sécurité d'entreprise Oracle NetSuite.
- **Licence** : MIT — RaccoDeck Extension Lab.
