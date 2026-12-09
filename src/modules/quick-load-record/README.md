# Quick Load Record (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[record-direct-navigator](../record-direct-navigator/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : L'accès direct et rapide à un enregistrement par son identifiant numérique a été fusionné dans l'outil complet de navigation directe.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[record-direct-navigator](../record-direct-navigator/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `quick-load-record` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de record-direct-navigator](../record-direct-navigator/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `quick-load-record`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `record-direct-navigator`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
