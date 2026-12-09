# CSV Response Viewer (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[csv-import-status-exporter](../csv-import-status-exporter/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : La visualisation détaillée des réponses d'import CSV et des erreurs de ligne a été fusionnée dans l'outil global de suivi et d'export des imports CSV.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[csv-import-status-exporter](../csv-import-status-exporter/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `csv-response-viewer` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de csv-import-status-exporter](../csv-import-status-exporter/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `csv-response-viewer`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `csv-import-status-exporter`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
