# Work Order Shortage Radar

## Intention et personas

Aide de lecture des composants pour les opérations, les consultants, la finance et le support. Le module observe le tableau local du document de contenu résolu ; il ne vérifie ni réservation, ni emplacement, ni stock serveur.

## Provenance et intégrité

Une ligne exige des quantités requise et disponible présentes et finies, avec un besoin non négatif. Une disponibilité négative reste un solde observé et indique une rupture pour un besoin positif ; elle ne couvre aucune unité. La disponibilité absente ne prend jamais la valeur requise. Les valeurs invalides ou ambiguës restent inconnues, sans quantité manquante ni couverture inventées. Un zéro reste zéro : besoin nul/disponibilité nulle est prêt ; besoin positif/disponibilité nulle est en rupture.

Les nombres suivent la langue explicite EN/FR et une syntaxe complète. Sans langue, `1,234` est ambigu. La quantité en stock est facultative et n'est pas déduite. La provenance interne conserve source, date et état estimé, incomplet, inconnu ou périmé. Une donnée périmée ne devient jamais prête.

Un mélange prêt/inconnu est incomplet et n'affiche pas 100 % prêts. Les pénuries connues restent visibles avec le compte des composants inconnus et une provenance incomplète.

## Guide d'utilisation

Activer le module et ouvrir une route d'ordre de fabrication prise en charge. Le scan initial ajoute un badge près du titre et colore uniquement les pénuries connues. Cliquer sur le badge fait défiler vers les composants. Un scan où une quantité devient inconnue retire son ancienne couleur de pénurie.

## Nettoyage et limites

La portée annule le scan initial et retire badge et classes possédées. La couleur inline et sa priorité sont conservées par élément exact ; refresh et cleanup restaurent seulement la dernière valeur encore possédée, sans écraser un changement externe ni une ligne de remplacement. Les classes natives préexistantes restent intactes. Le scan différé vérifie encore le document et sa route avant le rendu. Ce scan n'est pas un suivi temps réel. Les colonnes absentes ne prouvent pas que la fabrication est prête. Lectures, calculs signés, inconnus/zéros, provenance et exports du lot d'intégrité restent inchangés. Aucun champ natif n'est modifié.

## Acceptance, UAT et crédits

Fixtures : prêt, partiel, rupture, vide, absence, invalidité, zéros, mélange connu/inconnu, provenance périmée, lecteurs EN/FR, retrait d'une ancienne couleur et document embarqué. Aucune recette Classic/Redwood/Next sur compte réel n'a été exécutée pour ce changement. Tests : [work-order-shortage-radar.test.ts](../../../tests/work-order-shortage-radar.test.ts), [observed-business-values.test.ts](../../../tests/observed-business-values.test.ts). Inspirations et contributeurs restent déclarés dans les métadonnées.
