# Live GL Impact Simulator

Statut de gouvernance (2026-10-01) : expérimental et désactivé par défaut. Les preuves actuelles ne suffisent pas à une qualification stable des scénarios métier, de leur responsabilité et de la recette live. Aucun auteur, responsable ou résultat de recette n'est inventé. Les choix explicites enregistrés ou importés restent inchangés.

## Intention et personas

Simulation locale pour la finance, les consultants, les développeurs et le support. Le panneau lit les valeurs exposées du formulaire et construit une estimation de débits et crédits. Il ne consulte pas les règles comptables, la détermination des comptes, les livres, les allocations ni les écritures validées par le serveur. Une simulation n'est jamais une vérification comptable.

## Provenance et intégrité

Total, sous-total et taxe d'en-tête sont observés indépendamment. Une valeur absente, invalide, ambiguë ou non finie reste inconnue. Aucun total ne remplace le sous-total, aucune devise, entité ou affectation de compte n'est inventée. La langue du document métier EN/FR détermine les séparateurs ; sans langue, `1,234` reste ambigu. Les symboles/codes de devise reconnus et parenthèses négatives sont bornés, sans lecture partielle de texte. Un contrôle numérique peut fournir sa vraie `valueAsNumber`.

Le lecteur rassemble et déduplique les sous-listes identifiées d'articles, dépenses et journal. Il conserve les lignes réelles même nulles, négatives ou incomplètes et exclut les en-têtes et placeholders reconnus. Article et compte sont lus séparément. Une affectation absente reste vide en interne et s'affiche Inconnu. Il n'existe aucun compte fictif de vente, charge, banque, tiers ou taxe.

Un montant observé zéro reste zéro. Seul un montant absent peut être estimé par quantité × tarif, et uniquement avec deux opérandes connus. Un montant présent malformé reste inconnu. La taxe d'en-tête connue est utilisée une fois ; sinon, la taxe de ligne exige une couverture complète. Des observations contradictoires rendent le résultat incomplet. Une taxe absente ne vaut jamais zéro.

Les calculs locaux utilisent la représentation décimale courte des nombres finis déjà admis par ces lecteurs. Les sommes accumulent tous les termes avant conversion, et les produits quantité × tarif suivent la même frontière. Chaque résultat numérique doit rester fini et restituer exactement cette décimale après conversion en `Number` ; précision non représentable, dépassement et sous-flux non nul restent inconnus. Une somme intermédiaire non représentable ne supprime pas une annulation ultérieure. Les chiffres déjà admis, dont `0.30000000000000004`, ne sont pas effacés. Les comparaisons n'appliquent aucune tolérance au cent ; taxe, sous-total ou total non comparables rendent l'estimation incomplète. Cette frontière ne récupère pas la précision du texte d'origine et ne déclare aucune règle de devise, d'arrondi ou d'écriture serveur.

Les factures, commandes/devis projetés, avoirs clients, factures fournisseurs, avoirs fournisseurs, chèques et journaux conservent leurs types et identifiants de ligne. L'avoir fournisseur inverse la facture fournisseur. Un total d'en-tête manquant laisse le montant de la contrepartie inconnu ; il ne fabrique pas un équilibre.

## Guide d'utilisation et exports

Le panneau expose la source, l'heure de capture locale et l'état déjà fournis par le résultat. Une métadonnée absente ou une date UTC ISO invalide reste Inconnu ; le rendu ne remplace jamais une date manquante par l'heure actuelle. Cette date décrit l'observation locale, pas une écriture serveur. Estimation, incomplet, inconnu et périmé restent distincts, sans statut de vérification comptable.

Le nombre de lignes source détectées est localisé et reste distinct du nombre de lignes simulées. Si la simulation ne produit aucune ligne, le panneau dit seulement qu'aucune ligne simulée n'est disponible dans cette capture. Le tableau possède une légende et des en-têtes sémantiques ; actions et bandeau se replient sur une largeur réduite, avec défilement du tableau et tokens Redwood existants. La recette visuelle étroite/claire/sombre reste nécessaire séparément.

Ouvrir le module dans le Workbench puis Actualiser après une modification du formulaire. Le panneau expose l'estimation, les cellules inconnues et la complétude. L'égalité arithmétique et la complétude métier sont distinctes : comptes manquants, taxes inconnues/conflits, montants incomplets ou références périmées empêchent un résultat global favorable. Une capture vide n'est pas un équilibre à zéro.

Les exports conservent les huit colonnes Account, Debit, Credit, Entity, Department, Class, Location, Memo, les identifiants de fichier existants et la ligne Total. Chaque cellule numérique conserve deux décimales lorsque cette écriture restitue sa valeur ; sinon sa représentation décimale courte, éventuellement exponentielle, reste visible et exportée. Zéros et nombres signés restent typés jusqu'au sérialiseur commun ; les inconnus sont du texte explicite. Les captures incomplètes portent une notice adjacente et les actions Copier le TSV incomplet / Exporter le CSV incomplet, suivies d'un avertissement. Si une nouvelle lecture au clic découvre une capture devenue incomplète, le premier geste actualise la notice sans produire de sortie ; un second geste explicite est nécessaire. Sans ligne source, les actions sont désactivées. Aucune notice supplémentaire n'est ajoutée aux enregistrements CSV/TSV. La neutralisation commune des formules et du texte malveillant est conservée.

## Nettoyage, acceptance et UAT

Une session possède le document réel et les actions du panneau. La copie capture les données et attend le clipboard du document d'ouverture, avec annulation et délai borné ; fermeture, désactivation, navigation, remplacement d'iframe ou données modifiées empêchent une confirmation tardive. Absence, refus ou timeout ne sont pas annoncés comme un succès. Les formats et le second geste explicite sur une capture devenue incomplète restent inchangés.

Le panneau appartient au Workbench et le calcul se fait au rendu ou sur Actualiser/action d'export, sans observateur temps réel. Les fixtures couvrent EN/FR, parenthèses et valeurs malformées, zéros, montant zéro avec quantité/tarif non nuls, tables combinées, taxe une fois/conflit/manquante, compte inconnu, total absent, avoir fournisseur, journal signé, rendu littéral et exports de toutes les lignes. Aucune recette live Classic/Redwood/Next ni validation des écritures serveur n'a été réalisée pour ce changement.

## Evidence et crédits

Sources : [live-gl-engine.ts](live-gl-engine.ts), [module.entry.ts](module.entry.ts), [arithmétique décimale GL interne](../../core/utils/observed-gl-amount.ts). Tests : [gl-impact-live-simulator.test.ts](../../../tests/gl-impact-live-simulator.test.ts), [gl-observed-integrity.test.ts](../../../tests/gl-observed-integrity.test.ts), [gl-decimal-integrity-102.test.ts](../../../tests/gl-decimal-integrity-102.test.ts), [export-and-display-boundaries.test.ts](../../../tests/export-and-display-boundaries.test.ts). Inspirations et contributeurs restent déclarés dans les métadonnées du module.
