# Dataset, Workbook, and Report Exporter

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans NetSuite SuiteAnalytics, concevoir des jeux de données (*Datasets*) et des classeurs de travail (*Workbooks*) nécessite souvent de documenter les champs calculés, les jointures et les résumés de rapports pour l'équipe technique ou pour réécrire les requêtes en SuiteScript 2.1 via `N/query`. NetSuite ne propose aucun moyen standard d'exporter un résumé textuel ou un gabarit de code à partir d'un rapport ou d'un classeur affiché à l'écran.
- **Solution RaccoDeck** : *Dataset, Workbook, and Report Exporter* capture l'instantané de la structure visible d'un Dataset Builder, Workbook ou rapport NetSuite actif. Il génère en un clic un document de synthèse Markdown, un échafaudage de revue SuiteScript 2.1 (`define(['N/query'], ...)`) ou un starter TypeScript prêt pour le développement.
- **Architecture & Isolation** : Le module s'exécute dans un panneau de contrôle monté dans le Command Center. La capture des tableaux et liens d'analyse repose sur une inspection sélective et bornée du document de contenu actif sans aucune requête serveur ni altération des données de gestion.

## 2. Personas Cibles
- **Analyste BI & Contrôleur de Gestion** : Exportation de la documentation des métriques et des colonnes de rapports personnalisés.
- **Développeur SuiteAnalytics / SuiteScript** : Génération de squelettes de requêtes `N/query` fidèles aux classeurs conçus par les utilisateurs métier.
- **Administrateur NetSuite** : Recensement rapide des sources de données et liens d'analyses déployés sur le compte.
- **Consultant ERP** : Intégration de spécifications de rapports dans les livrables projets sans captures d'écran laborieuses.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Pages NetSuite cibles** | ✅ Datasets, Workbooks & Rapports | Détecte les routes d'analyse SuiteAnalytics et les pages `/app/common/report/` |
| **Interfaces NetSuite** | ✅ Classic, Redwood & Next | Analyse les conteneurs de rapports dans le shell actif ou sous iframe adaptative |
| **Command Center** | ✅ Totalement isolé | Rendu dans un ShadowRoot dédié ; ne modifie aucune cellule native |
| **Sécurité des données** | ✅ Bounded & Sanitized | Neutralise les formules hostiles et caviarde les en-têtes sensibles |

## 4. Guide d'Utilisation
- **Activation** : Activer dans *Options > Modules > Saved Searches & Exports*.
- **Accès depuis NetSuite** :
  1. Ouvrir un rapport standard/personnalisé, un Dataset Builder ou un Workbook NetSuite.
  2. Ouvrir le Command Center (`Ctrl+Maj+P`) et sélectionner **Dataset, Workbook, and Report Exporter**.
- **Actions disponibles** :
  - **Copy Markdown** : Copie la synthèse structurée des métadonnées, liens d'actifs et tableaux identifiés avec leurs en-têtes.
  - **Copy SuiteScript Review Scaffold** : Copie un module SuiteScript 2.1 avec structure `N/query` prête pour la révision de code.
  - **Copy SuiteScript 2.x TypeScript** : Copie un starter TypeScript moderne avec types de retour typés.

## 5. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Données de test anonymisées** : Utiliser un rapport financier standard (ex: Balance Générale ou Balance Âgée Clients) ou un Workbook de démonstration en Sandbox.
- **Scénario UAT-01 : Checklist "For Dummies" par Style UI** :
  - `[Common]` Ouvrir un rapport NetSuite ou un Workbook SuiteAnalytics.
  - `[Common]` Ouvrir le Command Center (`Ctrl+Maj+P`) et lancer "Dataset, Workbook, and Report Exporter".
  - `[Classic]` Sur l'interface Classic de NetSuite, vérifier que le collecteur inspecte le tableau principal `#report_div` ou la grille de données et affiche le nombre de lignes capturées.
  - `[Redwood]` Sur l'interface Redwood, vérifier que les polices et composants graphiques d'analyse Redwood n'entravent pas la détection des titres de tableaux.
  - `[Next]` Dans le contexte NextService / SuiteAnalytics JET, vérifier que si les données se trouvent dans une iframe imbriquée, l'adaptateur UI extrait correctement les colonnes visibles.
  - `[Command Center]` Cliquer sur "Copy Markdown" : coller dans un éditeur et vérifier la présence des sections Titre, Liens et Colonnes de résultats.
  - `[Command Center]` Cliquer sur "Copy SuiteScript review scaffold" : vérifier la présence du bloc `define(['N/query'], ...)`.
- **Scénario UAT-02 : Cas Limites & Bornes de Sécurité (Edge Cases)** :
  - `[Common]` Ouvrir une page non éligible (ex: Accueil NetSuite) et lancer le module : vérifier qu'un message explicatif indique qu'aucun actif d'analyse n'a été détecté.
  - `[Common]` Tester sur un rapport volumineux (plus de 500 lignes) : vérifier que les bornes de sécurité (limite de 5 000 lignes) sont respectées sans geler le navigateur.
- **Scénario UAT-03 : Cycle de Vie & Nettoyage** :
  - `[Common]` Fermer le panneau de l'exporteur : vérifier l'absence d'abonnements ou d'éléments orphelins dans le DOM.
  - `[Common]` Désactiver le module dans les Options de RaccoDeck.
- **Pass Criteria (Critères de succès)** :
  - Extraction rapide des en-têtes et métadonnées visibles.
  - Respect strict des limites de mémoire et de sécurité locale.
  - Zéro exécution de requête SQL/SuiteQL non sollicitée.
- **Fail Signals (Signaux d'échec)** :
  - Erreur JavaScript non interceptée bloquant le Command Center.
  - Exécution d'appels réseau vers des serveurs tiers.
  - Écriture involontaire dans le presse-papiers sans clic utilisateur explicite.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Conçu pour répondre aux besoins de documentation technique SuiteAnalytics exprimés par les architectes de données NetSuite.
- **Gouvernance Clean-Room** : Réimplémentation originale TypeScript de RaccoDeck conforme aux standards de sécurité zéro écriture serveur.
