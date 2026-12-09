# Script Upload (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[script-file-lab](../script-file-lab/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : Le téléversement direct de fichiers de script vers le File Cabinet depuis la fiche de script est désormais une fonction de script-file-lab.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[script-file-lab](../script-file-lab/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `script-upload` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de script-file-lab](../script-file-lab/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `script-upload`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `script-file-lab`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
