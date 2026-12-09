# Coloured Field Groups (Consolidé)

> [!NOTE]
> **Module Absorbé & Consolidé**
> Cette fonctionnalité historique a été intégrée et consolidée au sein du module canonique **[fixed-sublist-headers](../fixed-sublist-headers/README.md)**.
> Sa définition source (`module.definition.ts`) est maintenue à des fins de traçabilité d'architecture, de gouvernance et de migration automatique des réglages utilisateurs sans rupture.

## 1. Justification Architecturale de la Consolidation
- **Évitement des conflits DOM & CSS** : La colorisation visuelle des en-têtes et groupes de champs est désormais gérée de façon coordonnée dans le moteur d'affichage des sous-listes et formulaires.
- **Expérience Utilisateur Unifiée** : Le regroupement au sein de **[fixed-sublist-headers](../fixed-sublist-headers/README.md)** offre une interface fluide, un panneau de configuration centralisé et des performances optimales (réduction des injections DOM et suppression des écouteurs redondants).
- **Continuité des Réglages** : Les préférences et historiques précédemment configurés pour `coloured-field-groups` sont automatiquement redirigés vers les options du module successeur.

## 2. Accès à la Fonctionnalité & Documentation
Pour consulter le guide d'utilisation pas à pas, la matrice de compatibilité, les personas cibles et le cahier de recette UAT, veuillez vous référer directement à la documentation du module parent :

👉 **[Consulter la documentation complète de fixed-sublist-headers](../fixed-sublist-headers/README.md)**

## 3. Statut & Traçabilité
- **Identifiant technique** : `coloured-field-groups`
- **Statut plateforme** : `absorbed`
- **Module canonique successeur** : `fixed-sublist-headers`
- **Rétro-compatibilité** : Assurée via la couche de migration de RaccoDeck Core
