# More Record Actions (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[contextual-actions-toolbar](../contextual-actions-toolbar/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : L'injection de boutons d'actions supplémentaires sur les fiches d'enregistrements est rationalisée au sein de la barre d'outils contextuelle unique.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[contextual-actions-toolbar](../contextual-actions-toolbar/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `more-record-actions` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de contextual-actions-toolbar](../contextual-actions-toolbar/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `more-record-actions`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `contextual-actions-toolbar`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
