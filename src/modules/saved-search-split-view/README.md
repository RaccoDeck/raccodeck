# Saved Search Split View (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[in-search-preview](../in-search-preview/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : La vue fractionnée (split-view) des résultats de recherche enregistrée est unifiée avec l'outil de prévisualisation en direct in-search-preview.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[in-search-preview](../in-search-preview/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `saved-search-split-view` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de in-search-preview](../in-search-preview/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `saved-search-split-view`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `in-search-preview`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
