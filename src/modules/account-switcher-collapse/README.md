# Account Switcher Collapse (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[role-account-switcher](../role-account-switcher/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : Le repliage et le compactage du sélecteur de compte ont été intégrés dans le composant d'en-tête unifié role-account-switcher afin d'éviter les conflits d'empilement z-index.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[role-account-switcher](../role-account-switcher/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `account-switcher-collapse` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de role-account-switcher](../role-account-switcher/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `account-switcher-collapse`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `role-account-switcher`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
