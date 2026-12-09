# Three-Way Match Helper

## Intention et personas

Aide de lecture locale pour la finance, les acheteurs, les administrateurs et le support. Le module observe les colonnes de facture fournisseur dans le document de contenu résolu. Il n'interroge aucune commande ni réception serveur et n'atteste pas leur approbation.

## Provenance et intégrité

Une comparaison exige les quantités facturée, commandée et reçue ainsi que les tarifs facturé et de commande présents, finis et non négatifs. Une valeur absente ou invalide reste inconnue ; les valeurs facturées ne remplacent jamais les références manquantes. Une référence périmée reste périmée et ne produit pas de rapprochement favorable.

Les nombres suivent la langue explicite EN/FR du document et une syntaxe complète. Les cellules de tarif peuvent avoir un symbole ou code de devise reconnu en préfixe ou suffixe ; ce format ne valide pas la devise du compte. Sans langue connue, `1,234` est ambigu. Un zéro réellement observé est conservé. L'écart compare la facture à la réception et empêche de dépasser la quantité commandée ; une réception partielle conforme reste possible. La tolérance existante de 1 % est conservée.

La provenance interne conserve source, date et état estimé, incomplet, inconnu ou périmé. Un résultat DOM est une estimation locale, pas une validation comptable. Une ligne sans référence est non rapprochée, sans pourcentage inventé. Un mélange conforme/inconnu est incomplet ; les anomalies connues restent visibles.

## Guide d'utilisation

Activer le module et ouvrir une route de facture fournisseur prise en charge. Le scan initial ajoute le badge et les pastilles. Les comparaisons indisponibles sont neutres. Cliquer sur le badge fait défiler vers les articles. Les propres pastilles sont exclues des lectures ultérieures de tarif.

## Nettoyage et limites

La portée de cycle de vie annule le scan initial et retire badge et pastilles. Ce scan n'est pas un suivi temps réel des changements. Les colonnes non exposées restent inconnues. Aucun champ ou montant natif n'est modifié.

## Acceptance, UAT et crédits

Fixtures : valeurs complètes, zéros, références absentes/invalides/périmées, réception partielle, dépassement de commande, mélange conforme/inconnu, lectures EN/FR, nouvelle lecture après une pastille et propriété du document embarqué. Aucune recette Classic/Redwood/Next sur compte réel n'a été exécutée pour ce changement. Tests : [three-way-match-helper.test.ts](../../../tests/three-way-match-helper.test.ts), [observed-business-values.test.ts](../../../tests/observed-business-values.test.ts). Inspirations et contributeurs restent déclarés dans les métadonnées.
