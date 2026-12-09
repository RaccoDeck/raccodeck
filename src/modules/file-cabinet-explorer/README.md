# File Cabinet Explorer

Fast lightweight visual file navigator, search index, and folder tree viewer for NetSuite File Cabinet.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, la gestion du classeur de documents (*File Cabinet* sur `/app/common/media/mediaitemfolders.nl`) souffre d'une navigation par rechargement complet de page à chaque clic de dossier :
- L'arborescence native est lente à charger et rend fastidieuse la recherche de fichiers SuiteScript ou d'images de modèles.
- Il n'existe pas de moteur de filtrage instantané pour retrouver un fichier par son nom ou son extension sans soumettre une nouvelle recherche enregistrée.
- Télécharger un lot de fichiers ou copier les URLs d'accès direct nécessite de multiples manipulations répétitives.

### Solution RaccoDeck
Le module `file-cabinet-explorer` injecte un explorateur de fichiers ultra-rapide et réactif :
- **Navigation dans l'arborescence sans rechargement** : chargement asynchrone des sous-dossiers avec mise en cache locale performante.
- **Filtre de recherche instantané** : recherche au fil de la frappe par nom de fichier, extension (`.js`, `.xml`, `.css`, `.png`) ou date de modification.
- **Copie d'URLs d'accès direct** : boutons en un clic pour copier l'URL directe du fichier dans le presse-papiers.
- **Zero-Leakage & Respect z-index** : composant Workbench isolé sous z-index < 99, 100% SVG Redwood, libération intégrale des écouteurs au démontage.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Navigation rapide dans les répertoires `SuiteScripts` et ouverture des fichiers sources | Gain de temps considérable au quotidien sans rechargement de page |
| **Admin** | Vérification des quotas de stockage et organisation des dossiers sensibles | Visibilité immédiate sur les volumes et les arborescences |
| **Consultant** | Déploiement et contrôle des assets de templates (logos, feuilles CSS) | Vérification instantanée des liens directs |
| **Finance** | Consultation des pièces jointes et justificatifs de clôture archivés | Accès simplifié aux répertoires de facturation |
| **Power-User** | Classement des documents de communication et contrats clients | Ergonomie moderne similaire à un gestionnaire de fichiers natif |
| **Support** | Diagnostic des images ou scripts manquants sur les pages NetSuite | Vérification en quelques secondes de la présence physique d'un fichier |

---

## 3. Guide d'Utilisation & Workflow

1. **Accès au module** : naviguer sur le File Cabinet NetSuite (`Documents > Fichiers > Classeur de documents`) ou ouvrir **File Cabinet Explorer** depuis le Workbench.
2. **Parcours des dossiers** :
   - Cliquer sur un dossier dans le panneau de gauche pour déplier son contenu sans rechargement de page.
   - Consulter la liste des fichiers avec taille et date de dernière modification dans le volet droit.
3. **Recherche instantanée** :
   - Saisir un nom de fichier dans la barre de filtre (ex: `custom_invoice.js`).
   - La liste se réduit en temps réel pour n'afficher que les fichiers correspondants.
4. **Actions sur fichier** :
   - Cliquer sur l'icône de copie pour obtenir le lien direct vers le fichier.
   - Cliquer sur l'icône de téléchargement pour ouvrir le fichier dans un nouvel onglet.
5. **Fermeture** : fermer le panneau ou appuyer sur `Escape`.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Hôte Workbench** : monté dans le volet latéral avec allocation d'un conteneur dédié.
- **Budgets de ressources** :
  - **Requêtes réseau** : appels de lecture de dossiers asynchrones avec annulation immédiate en cas de changement de sélection.
  - **Budget mémoire** : mise en cache bornée aux 100 derniers dossiers visités.
  - **Nettoyage automatique** : à la fermeture, tous les écouteurs de clic et le cache local éphémère sont libérés.
- **Conformité visuelle** : 100% SVG Redwood (`folder`, `folder-code`, `download`, `copy`, `close`). Zéro émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer vers `/app/common/media/mediaitemfolders.nl` sous interface Classic.
2. Ouvrir le volet de l'explorateur : vérifier que les dossiers s'affichent avec des icônes SVG Redwood `folder`.

### [Redwood] — Interface Moderne Oracle Redwood
1. Accéder au module sous thème Redwood.
2. Vérifier que la liste des fichiers adopte la typographie système et que le survol des lignes active un rétroéclairage doux `#f1f5f9`.

### [Next] — Interface SuiteExperience / Next
1. Ouvrir l'outil sous interface Next.
2. Vérifier que le défilement de la liste des fichiers est fluide et n'interfère pas avec les en-têtes Next.
3. Presser `Escape` : vérifier la fermeture instantanée du volet.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Tester la copie d'un lien direct vers un fichier : vérifier que l'URL copiée dans le presse-papiers est valide et commence par `https://`.

### [Common] — Essais Fonctionnels Transversaux
1. **Validation de dossier vide** : ouvrir un dossier sans fichier : vérifier l'affichage explicite *"Empty folder"*.
2. **Zero-Leakage** : fermer le panneau : s'assurer qu'aucun nœud orphelin ne subsiste dans le document.
