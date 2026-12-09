# Workflow Helper (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[workflow-field-finder](../workflow-field-finder/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : Les assistances génériques sur les diagrammes de workflows ont été regroupées pour éviter les doublons d'observateurs DOM sur le canvas SuiteFlow.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[workflow-field-finder](../workflow-field-finder/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `workflow` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de workflow-field-finder](../workflow-field-finder/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `workflow`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `workflow-field-finder`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
