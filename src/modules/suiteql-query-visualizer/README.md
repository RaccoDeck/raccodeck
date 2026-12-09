# SuiteQL Query Visualizer

## Intention et contrat

Le module `suiteql-query-visualizer` aide à lire et préparer du texte SuiteQL dans le panneau du Command Center. Il est désactivé par défaut dans cette distribution ; les préférences explicites enregistrées ou importées sont conservées. Ce statut ne qualifie aucune exécution dans un compte NetSuite.

## Entrée et sortie

La zone de saisie possède un nom accessible. Elle accepte une requête fournie par l'utilisateur ou les deux exemples intégrés : transactions/lignes et factures client. Les exemples sont du texte de démonstration, pas des données récupérées dans un compte.

L'analyseur local extrait les tables et jointures et génère un Mini-ERD SVG dérivé
du texte de la requête. Les clés candidates viennent des noms de colonnes ; elles
ne prouvent aucune PK/FK ni relation du schéma réel. Le panneau affiche cette
provenance comme estimée, sans lecture du catalogue de schéma. L'analyseur formate
le texte, détecte une clause `FETCH FIRST` ou `LIMIT`, et peut ajouter
`FETCH FIRST 50 ROWS ONLY`. Le bouton « Add Row Limit (50) » ne prouve ni la validité
de la requête, ni sa gouvernance, ni son résultat métier. Parseur et formats sont
conservés ; aucun résultat de compte n'est inventé.

Le panneau affiche le graphe ERD vectoriel ainsi qu'un extrait SuiteScript 2.1 généré par l'analyseur. Il ne lance aucune requête, aucun script utilisateur et aucune écriture NetSuite. Aucun horodatage de rafraîchissement ou résultat vérifié n'est présenté.

## Utilisation

1. Ouvrir SuiteQL Query Visualizer depuis le Command Center.
2. Saisir le texte ou choisir un exemple.
3. Utiliser le formatage, examiner les tables/jointures et revoir la limite avant une éventuelle exécution dans un outil distinct.
4. Copier l'extrait SuiteScript si nécessaire. Le succès est annoncé seulement après confirmation du presse-papiers du document propriétaire et si le panneau, son URL et la requête restent courants.

La copie utilise le service partagé `copyTextToClipboard`, un signal d'annulation et un délai de cinq secondes, sans solution de repli qui déplace le focus. Une indisponibilité, un rejet ou un délai dépassé annonce une confirmation absente. Une fermeture, un remplacement, une désactivation ou une nouvelle saisie empêche le retour visuel obsolète. Une opération native de presse-papiers déjà démarrée peut avoir eu un effet ; l'annulation ne constitue pas un retour arrière.

Les helpers de tiroir existants conservent les IDs `nsp-suiteql-visualizer-trigger` et `nsp-suiteql-visualizer-drawer`. Leur bouton de fermeture révoque les copies possédées avant de retirer le tiroir. Le panneau normal utilise le scope réel fourni par le Workbench.

## Présentation et accessibilité

Les contrôles et statuts utilisent les primitives et icônes SVG du catalogue partagé. Les surfaces propres au module suivent les variables `--nsp-rds-*` ; aucun reset du document NetSuite n'est ajouté. Les noms de contrôles et messages disposent de clés de traduction avec fallback anglais.

Le sombre est une projection de l'extension : ce travail ne constitue ni une certification Oracle, ni une migration de toutes les surfaces des autres modules. Le style natif NetSuite et les préférences de thème ne sont pas modifiés.

## Preuves et limites

Les tests ciblés exercent le parseur réel, les helpers UI, le montage du panneau, le presse-papiers du document et les réponses tardives avec le scope réel. La qualification visuelle Chrome/Firefox, les thèmes natifs et les essais authentifiés restent des étapes séparées. Aucun gain chronométré, couverture complète de SQL, plafond DOM, fermeture globale Escape ou absence générale de fuite n'est revendiqué.

Le registre de contributeurs actuel est vide. Aucun auteur, crédit ou résultat UAT n'est inventé ici.
