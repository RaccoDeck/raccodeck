# Saved Search Templates (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[saved-search-exporter](../saved-search-exporter/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : La gestion des gabarits et templates de recherches sauvegardées est centralisée dans l'outil d'export et de documentation de recherches.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[saved-search-exporter](../saved-search-exporter/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `saved-search-templates` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de saved-search-exporter](../saved-search-exporter/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `saved-search-templates`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `saved-search-exporter`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
