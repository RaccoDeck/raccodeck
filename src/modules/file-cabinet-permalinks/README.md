# File Cabinet Permalinks

Le module reste expérimental et désactivé par défaut. Sa présence dans le catalogue ne constitue pas une qualification. L'accord explicite du propriétaire du projet, après revue de gouvernance, est requis avant toute réintroduction qualifiée. Les choix explicites déjà enregistrés sont conservés.

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans le gestionnaire de fichiers NetSuite (*File Cabinet*), les URLs de téléchargement ou d'accès aux dossiers contiennent souvent des paramètres de redirection temporaires (`&whence=`, tokens éphémères) ou des URLs relatives fragiles. Lorsqu'un consultant ou développeur souhaite intégrer un lien direct vers un fichier (template, ressource image, documentation) dans un script, un ticket Jira ou un email, le lien se brise fréquemment après expiration de session.
- **Solution RaccoDeck** : *File Cabinet Permalinks* génère et copie en 1 clic des URLs pérennes canoniques pour n'importe quel fichier (`/core/media/media.nl?id=...`) ou dossier (`/app/common/media/mediaitemfolders.nl?folder=...`). Il injecte des boutons de copie directe sur la vue liste des dossiers, sur la fiche fichier et dans le panneau Workbench RaccoDeck.

## 2. Personas Cibles
- **Développeur SuiteScript** : Récupération instantanée de l'URL directe canonique d'un fichier script, template HTML ou asset pour inclusion dans du code SuiteScript.
- **Consultant Fonctionnel / ERP** : Partage de modèles de documents, imports CSV et spécifications stockés dans le File Cabinet.
- **Administrateur NetSuite** : Audit des emplacements de fichiers et transmission de liens d'accès directs aux utilisateurs.
- **Support & Diagnostic Helpdesk** : Accès rapide aux fichiers de logs ou pièces jointes problématiques.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ File & Folder | Compatible vues dossiers, fiches fichiers et fiches dossiers |
| **Interfaces NetSuite** | ✅ Redwood & Classic | S'adapte au tableau natif du File Cabinet et aux pages individuelles |
| **Types d'enregistrements** | ✅ File Cabinet | Spécifique à `/app/common/media/*` |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Actif sur le gestionnaire de fichiers principal |

## 4. Guide d'Utilisation
- **Activation & Emplacement** :
  - Activer dans *Options > Modules > File Cabinet*.
  - Naviguer vers *Documents > Fichiers > Gestionnaire de fichiers* (`/app/common/media/mediaitemfolders.nl`).
- **Actions Rapides Disponibles** :
  1. **Sur la liste des dossiers** : Un bouton de copie de lien pérenne apparaît dans l'en-tête pour le dossier courant, ainsi que sur chaque ligne de fichier ou sous-dossier listé.
  2. **Sur la fiche d'un fichier** (`/app/common/media/mediaitem.nl`) : Un bouton *Copier lien direct* est injecté dans la barre d'actions supérieure.
  3. **Dans le Workbench RaccoDeck** : Un onglet *File Cabinet Permalinks* permet de saisir n'importe quel ID numérique de fichier ou de dossier pour générer instantanément son URL canonique HTTPS sans même naviguer dans le File Cabinet.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser un compte Sandbox avec au moins un dossier et un fichier public ou interne de test.
- **Scénario UAT-01 : Copie de Permalien depuis le File Cabinet (Happy Path)** :
  1. Naviguer dans le File Cabinet NetSuite.
  2. Vérifier que chaque ligne de fichier comporte un bouton d'action de lien pérenne.
  3. Cliquer sur le bouton d'un fichier : vérifier l'apparition du toast de confirmation.
  4. Coller dans un nouvel onglet : vérifier que l'URL générée est strictement canonique (`https://.../core/media/media.nl?id=...`).
  5. Ouvrir le Workbench RaccoDeck et tester le générateur par ID : saisir un ID de fichier et vérifier l'exactitude du lien généré.
- **Scénario UAT-02 : Dossier racine ou ID invalide (Edge Cases)** :
  1. Naviguer sur la racine du File Cabinet : vérifier que le bouton d'en-tête s'adapte sans générer d'URL cassée.
  2. Saisir des caractères non numériques dans le champ de recherche du Workbench : vérifier que le composant gère l'erreur sans exception console.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Rafraîchir le File Cabinet : vérifier que tous les boutons injectés dans le tableau sont retirés sans modifier la structure des colonnes natives.
- **Pass Criteria (Critères de succès)** :
  - URLs pérennes fonctionnelles quel que soit le contexte de navigation de l'utilisateur.
  - Zéro altération du comportement natif de téléchargement ou de suppression de NetSuite.
  - Fonctionnement strictement en lecture seule.
- **Fail Signals (Signaux d'échec)** :
  - Décalage de la grille de fichiers ou masquage des cases à cocher natives.
  - Génération d'URL pointant vers un environnement tiers non authentifié.
  - Conflits avec le glisser-déposer natif de fichiers.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Conçu et implémenté en clean-room lors de la Phase 3 de RaccoDeck pour pallier l'absence de liens pérennes simples dans le File Cabinet.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome respectant les normes de sécurité de l'ancre File Cabinet et le design Redwood. Zéro code externe.
