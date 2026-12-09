# Snippet Library

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Les développeurs et consultants SuiteScript perdent un temps précieux à rechercher et réécrire des fragments de code récurrents (ex : chargement de sous-listes, exécution de requêtes SuiteQL paginées, recherche de valeurs de champs personnalisés, inspection de contexte de session). L'absence de catalogue unifié favorise la duplication, les snippets non testés et les risques d'exécution accidentelle de code destructeur ou mal sécurisé directement en console de production.
- **Solution RaccoDeck** : *Snippet Library* affiche trois modèles de code dans le Workbench et les filtre par mot-clé, API ou risque déclaré. La validation vérifie les métadonnées et rejette les niveaux déclarés `write` et `destructive`. `runSnippetFixtureTests` vérifie uniquement la présence de chaînes attendues dans le code : ce n'est ni une exécution, ni une analyse de sécurité ou de syntaxe. Le panneau n'exécute jamais les snippets et ne certifie pas leur innocuité.

## 2. Personas Cibles
- **Développeur SuiteScript** : Accès instantané à des modèles de code standardisés (SuiteScript 2.1, SuiteQL, N/record, N/search) prêts à l'emploi.
- **Administrateur NetSuite** : Consultation de modèles dont le contexte et les effets doivent être revus avant toute utilisation.
- **Consultant Technique / ERP** : Partage de patterns de requêtage robustes lors des phases de prototypage et de build.
- **Support & Diagnostic Helpdesk** : Lecture de modèles pour préparer un diagnostic ; aucune exécution depuis ce panneau.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | Panneau local | Les tests locaux ne prouvent pas tous les modes NetSuite |
| **Interfaces NetSuite** | Workbench | Le code est affiché en texte, sans coloration syntaxique ; UAT native distincte |
| **APIs supportées** | ✅ SuiteScript 2.0 / 2.1 / SuiteQL | Filtres déclaratifs sur les modules requis (ex: `N/search`, `N/record`) |
| **Contexte de sécurité** | Risque déclaratif | Le rejet d'un niveau déclaré ne garantit pas l'absence d'écriture dans le code |

## 4. Guide d'Utilisation
- **Activation & Accès** :
  - Activer dans *Options > Modules > Outils Développeur & Admin*.
  - Ouvrir le Workbench RaccoDeck (`Ctrl+Maj+P` ou via le lanceur) et sélectionner *Snippet Library*.
- **Recherche & Exploration** :
  1. Utiliser le champ nommé *Filter snippets* / *Filtrer les snippets* pour filtrer par mot-clé ou API. Sans correspondance, un message explicite apparaît ; effacer le filtre rétablit les trois fiches. Seuls ces nouveaux libellés et le message vide sont localisés dans ce lot.
  2. Chaque fiche de snippet présente :
     - Le titre descriptif du snippet et son identifiant unique.
     - Le niveau de risque (`read` ou `export`).
     - Les modules SuiteScript prérequis (ex: `N/query`, `N/runtime`).
     - L'indicateur de validation des métadonnées (`valid`) et de présence des chaînes attendues (`tests X/Y`), sans exécution du code.
     - Le bloc de code formaté en prévisualisation.
- **Copie & Utilisation** :
  - Cliquer sur le bouton *Copy snippet* pour copier le code dans le presse-papier.
  - Relire le code et adapter ses paramètres dans un éditeur. La copie ne l'exécute pas ; son exécution éventuelle relève d'un autre workflow explicitement autorisé.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Fixture locale anonyme pour le filtre ; compte de démonstration et plan distinct pour toute UAT NetSuite.
- **Scénario UAT-01 : Consultation et Copie d'un Snippet (Happy Path)** :
  1. Ouvrir le Workbench et sélectionner *Snippet Library*.
  2. Vérifier que la liste des snippets déclaratifs intégrés s'affiche correctement.
  3. Saisir `search` dans la barre de recherche : vérifier que seuls les snippets liés à `N/search` restent visibles.
  4. Vérifier que l'indicateur de tests affiche un résultat 100% réussi (ex: `valid | tests 1/1`).
  5. Cliquer sur le bouton *Copy snippet* : coller dans un éditeur externe et vérifier que le code est copié fidèlement sans altération d'indentation.
- **Scénario UAT-02 : Métadonnées et limites de validation** :
  1. Vérifier qu'aucun snippet de la bibliothèque ne comporte de risque `write` ou `destructive`.
  2. Distinguer les métadonnées validées, les chaînes attendues et une réelle vérification de sécurité : cette dernière n'est pas fournie par le panneau.
- **Scénario UAT-04 : Filtre sans résultat, en anglais et français** :
  1. Vérifier le libellé visible associé au filtre et les trois fiches initiales.
  2. Saisir une chaîne absente : zéro fiche et un seul message de statut poli localisé.
  3. Saisir `N/search` : seule la fiche *Saved search load smoke read* reste.
  4. Effacer, puis saisir des espaces : les trois fiches reviennent, sans message vide résiduel ni perte de focus.
- **Scénario UAT-03 : Nettoyage & Zero-Leakage (Lifecycle & Cleanup)** :
  1. Fermer le Workbench.
  2. Vérifier que les écouteurs d'événements de recherche et de copie sont proprement détachés du document hôte.
  3. S'assurer qu'aucun élément visuel ne pollue le DOM applicatif NetSuite après fermeture.
- **Pass Criteria (Critères de succès)** :
  - Filtrage fluide et temps de réponse instantané à la frappe.
  - Filtre nommé, message sans résultat explicite et retour des fiches à l'effacement.
  - Copie à vérifier séparément si autorisée ; aucune confirmation visuelle n'est actuellement fournie par le bouton et ce lot ne qualifie pas le presse-papier.
  - Métadonnées de risque `read` et `export`, sans prétendre certifier le code.
- **Fail Signals (Signaux d'échec)** :
  - Erreur de copie du presse-papier due à des permissions manquantes non interceptées.
  - Fuite de mémoire lors de saisies rapides successives dans le champ de recherche.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par les collections de snippets et bibliothèques de scripts partagées par la communauté mondiale des développeurs SuiteScript (*Slack SuiteCloud*, forums NetSuite).
- **Gouvernance Clean-Room** : Implémentation indépendante. Les vérifications déclaratives et les tests du filtre ne constituent pas une certification de sécurité des snippets.
