# Feature Credits Center

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans un projet d'extension open-source intégrant de nombreuses contributions communautaires et fonctionnalités inspirées de scripts du domaine public, il est fréquent que les crédits d'auteurs, licences de code (MIT, Apache, BSD) et liens de soutien soient disséminés, invisibles pour l'utilisateur final ou difficiles à auditer sur le plan légal et de la conformité open-source.
- **Solution RaccoDeck** : *Feature Credits Center* est le centre névralgique de transparence et de gouvernance éthique de RaccoDeck. Il centralise pour chaque fonctionnalité active la liste vérifiée de ses contributeurs, auteurs et mainteneurs, sa licence d'exploitation, ainsi que des liens sécurisés de contact et de mécénat (GitHub Sponsors, Buy Me a Coffee). Il dispose d'un moteur de recherche multi-critères et garantit une ouverture sécurisée des liens externes sans risque de fuite de contexte.

## 2. Personas Cibles
- **Contributeur Open Source** : Visibilité claire de ses contributions au projet et lien vers ses espaces de parrainage ou profil public.
- **Administrateur NetSuite & Responsable Conformité** : Audit des licences open-source intégrées au sein de l'extension déployée en entreprise.
- **Consultant & Développeur Partenaire** : Identification des référents techniques par module pour des propositions d'amélioration ou de correctif.
- **Utilisateur & Sponsor** : Soutien direct aux créateurs des fonctionnalités les plus utiles au quotidien via les liens de donation vérifiés.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ View & Edit | Accessible depuis le Workbench et les pages d'administration |
| **Interfaces NetSuite** | ✅ Redwood & Classic | Intégration harmonieuse avec les chartes graphiques supportées |
| **Sécurité des liens** | ✅ Strict Noopener/Noreferrer | Neutralisation des risques de navigation malveillante via reverse tabnabbing |
| **Niveaux de risque** | ✅ Export Only | Module strictement informatif ne modifiant aucune donnée ERP |

## 4. Guide d'Utilisation
- **Activation & Accès** :
  - Activer dans *Options > Modules > Core Surfaces* ou *Outils Développeur*.
  - Lancer la palette de commandes (`Ctrl+Maj+P`) et sélectionner *Feature Credits Center* (ou y accéder depuis les Options de l'extension).
- **Navigation & Recherche dans les Crédits** :
  1. Le panneau récapitulatif affiche l'ensemble des modules triés par nom alphabétique convivial.
  2. Chaque carte ou ligne détaillée présente :
     - Le titre et l'identifiant technique du module.
     - La catégorie fonctionnelle et la surface d'exécution.
     - La licence open-source applicable (ex: MIT).
     - La liste des contributeurs avec leur rôle (ex: auteur initial, mainteneur, relecteur).
     - Les boutons de contact et liens de sponsoring éthique (*Funding*).
  3. Utiliser le champ de recherche textuel pour filtrer par contributeur, licence, niveau de risque ou intitulé de fonctionnalité.
- **Soutien aux Auteurs** :
  - Cliquer sur un lien de mécénat ou de profil pour ouvrir la page officielle de soutien dans un nouvel onglet isolé en toute sécurité.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Toute session de test dans un environnement de démonstration ou de production.
- **Scénario UAT-01 : Consultation et Recherche de Crédits (Happy Path)** :
  1. Ouvrir *Feature Credits Center* via le Workbench.
  2. Vérifier que la liste des modules s'affiche avec leurs licences respectives (ex: `MIT`).
  3. Saisir le nom d'un module ou d'un auteur dans la barre de recherche : vérifier que le filtrage réagit instantanément.
  4. Vérifier que les liens de contact et de sponsoring s'affichent avec l'attribut `rel="noopener noreferrer"`.
- **Scénario UAT-02 : Sécurité des Liens et Navigation (Security Check)** :
  1. Cliquer sur un lien externe de don ou de profil : vérifier qu'il s'ouvre dans un nouvel onglet sans accès à l'objet `window.opener` de NetSuite.
  2. Vérifier qu'aucune requête externe automatique n'est déclenchée sans interaction délibérée de l'utilisateur.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Lifecycle & Cleanup)** :
  1. Fermer le volet des crédits.
  2. Vérifier la libération immédiate des écouteurs de saisie et la suppression des noeuds DOM associés.
  3. S'assurer de l'absence totale de dérive mémoire ou d'impact sur les performances de NetSuite.
- **Pass Criteria (Critères de succès)** :
  - Rendu fidèle et exhaustif de tous les contributeurs et licences.
  - Filtrage temps réel réactif et liens externes strictement sécurisés.
  - Nettoyage DOM rigoureux à la fermeture.
- **Fail Signals (Signaux d'échec)** :
  - Lien externe sans attributs de sécurité appropriés.
  - Blocage ou gel de l'affichage lors de la saisie dans le filtre de recherche.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par les chartes d'attribution open-source, les standards GitHub Sponsors et les initiatives éthiques de financement de logiciels libres.
- **Gouvernance Clean-Room** : Réalisé selon les directives de gouvernance et de transparence de la plateforme RaccoDeck.
