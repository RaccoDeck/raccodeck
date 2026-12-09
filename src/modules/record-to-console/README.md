# Record To Console (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[console-module-loader](../console-module-loader/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : L'export immédiat de l'objet currentRecord vers la console développeur fait partie des raccourcis du pont console-module-loader.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[console-module-loader](../console-module-loader/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `record-to-console` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de console-module-loader](../console-module-loader/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `record-to-console`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `console-module-loader`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
