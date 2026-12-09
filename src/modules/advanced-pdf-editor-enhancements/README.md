# Advanced PDF Editor Enhancements (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[advanced-pdf-template-documenter](../advanced-pdf-template-documenter/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : Les assistances d'édition pour modèles de documents PDF/HTML ont été regroupées avec l'outil de documentation et de diff de templates avancés.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[advanced-pdf-template-documenter](../advanced-pdf-template-documenter/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `advanced-pdf-editor-enhancements` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de advanced-pdf-template-documenter](../advanced-pdf-template-documenter/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `advanced-pdf-editor-enhancements`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `advanced-pdf-template-documenter`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
