# Quick Search Palette

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Le champ de recherche globale natif de NetSuite est optimisé pour les entités et transactions, mais il est lent et inadapté pour accéder rapidement aux pages d'administration récurrentes (Company Information, Enable Features, Manage Roles, Workflows, Custom Records) ou pour sauter directement dans les logs d'exécution d'un script en cours de développement. Les administrateurs et développeurs perdent un temps précieux à naviguer dans les menus de configuration.
- **Solution RaccoDeck** : *Quick Search Palette* est un lanceur rapide accessible depuis le Workbench et le Command Center. Il intègre des accès directs instantanés vers les 8 grands centres d'administration NetSuite et détecte intelligemment les saisies d'identifiants de script (ex: `customscript_order_sync` ou un ID numérique interne) pour proposer un lien immédiat vers la page filtrée des logs d'exécution correspondants.

## 2. Personas Cibles
- **Administrateur NetSuite** : Accès instantané en un clic aux pages maîtresses de configuration (*Enable Features*, *Company Information*, *Manage Roles*, *SuiteFlow Workflows*).
- **Développeur SuiteScript** : Détection automatique des IDs `customscript_*` et routage immédiat vers les logs d'exécution pour un débogage rapide.
- **Power User / Opérations** : Saut rapide vers la création de recherches sauvegardées et le File Cabinet sans passer par l'arborescence des menus.
- **Support & Diagnostic Helpdesk** : Inspection accélérée des déploiements et des erreurs d'exécution de scripts.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ Global NetSuite | Accessible depuis n'importe quelle page NetSuite |
| **Interfaces NetSuite** | ✅ Redwood & Classic | Intégré dans le Workbench et les modales isolées Redwood |
| **Types d'enregistrements** | ✅ Indépendant | Fonctionne sur tout le compte NetSuite |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Isolé sur la fenêtre principale |

## 4. Guide d'Utilisation
- **Activation & Accès** :
  - Activer dans *Options > Modules > Navigation & Session*.
  - Ouvrir via le Command Center (raccourci `Ctrl/Cmd+Shift+K`) ou le panneau latéral Workbench en cliquant sur *Quick Search Palette*.
- **Navigation & Raccourcis Disponibles** :
  1. À l'ouverture, la palette présente les raccourcis directs d'administration :
     - 🏢 *Company Information* (`/app/setup/company/companyinfo.nl`)
     - ⚙️ *Enable Features* (`/app/setup/company/companyfeatures.nl`)
     - 🛡️ *Manage Roles* (`/app/setup/role/roles.nl`)
     - 📜 *Script Execution Logs* (`/app/common/scripting/scriptrecordloglist.nl`)
     - 🚀 *Script Deployments* (`/app/common/scripting/scriptdeployments.nl`)
     - 🔄 *SuiteFlow Workflows* (`/app/common/workflow/workflowlist.nl`)
     - 🗃️ *Custom Record Types* (`/app/common/custom/custrecords.nl`)
     - 📁 *File Cabinet* (`/app/common/media/mediaitemfolders.nl`)
  2. **Recherche Globale & Mots-Clés** : Saisir une requête pour filtrer les destinations ou générer un lien direct vers la recherche globale NetSuite avec le terme cherché.
  3. **Routage Direct des Logs de Script** : Saisir un préfixe de script (ex: `customscript_invoice_flow` ou `1234`) : un lien dynamique spécifique s'affiche automatiquement en tête de liste : *« Open Script Logs for customscript_... »*.
- **Ouverture Sécurisée** : Chaque destination s'ouvre dans un nouvel onglet avec `target="_blank"` et `rel="noreferrer"` pour préserver le contexte de travail en cours.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser un compte Sandbox ou Demo avec des scripts déployés.
- **Scénario UAT-01 : Navigation Directe Administration (Happy Path)** :
  1. Ouvrir le Command Center (`Ctrl+Shift+K`) et sélectionner *Quick Search Palette*.
  2. Vérifier que la palette s'ouvre avec les 8 accès d'administration clairement listés.
  3. Cliquer sur le raccourci *Company Information* : vérifier qu'un nouvel onglet s'ouvre sur la page `/app/setup/company/companyinfo.nl`.
  4. Cliquer sur *Enable Features* : vérifier l'ouverture sur `/app/setup/company/companyfeatures.nl`.
- **Scénario UAT-02 : Détection Dynamique des Script Logs (Edge Cases)** :
  1. Dans le champ de recherche de la palette, saisir `customscript_test_processor`.
  2. Constater l'apparition immédiate du lien contextuel : *Script Logs: customscript_test_processor*.
  3. Cliquer sur le lien : vérifier que l'URL générée pointe vers `/app/common/scripting/scriptrecordloglist.nl?script=...` avec le bon identifiant.
  4. Effacer le texte et saisir uniquement un chiffre `456` : constater l'apparition du lien vers le script ayant l'ID interne `456`.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Fermer la palette en appuyant sur `Échap`.
  2. Vérifier que le focus retourne sur la page NetSuite sans blocage de défilement.
  3. Rouvrir la palette : vérifier que la recherche précédente est réinitialisée et qu'aucun état périmé ne persiste.
- **Pass Criteria (Critères de succès)** :
  - Génération exacte des URLs relatives au domaine NetSuite courant (`origin`).
  - Aucun scraping de données sensibles ou d'appel réseau superflu.
  - Fermeture et réouverture immédiates avec zéro fuite mémoire.
- **Fail Signals (Signaux d'échec)** :
  - Redirection vers un domaine externe non NetSuite.
  - Liens morts ou erreurs 404 sur les URLs d'administration.
  - Perte de la réactivité du champ lors de la saisie rapide au clavier.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Absorbé et inspiré par les flux de travail de *NetSuite QuickSearch Pro* (Howell Manongsong), *ZooKeeper (Oracle NetSuite Extension)*, *NS Quick Actions* (VerdeOS) et *SuiteAdvanced for NetSuite* (burkybang / Adam Smith).
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome au sein du shell de navigation Workbench de RaccoDeck. Aucune ressource graphique propriétaire ni code externe n'a été importé.
