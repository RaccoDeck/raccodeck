# Sales Order Quick Stock HUD

## Intention et personas

Aide de lecture pour les commerciaux, les opérations, les consultants et le support. Sur une commande client ou un devis, le badge compare les quantités demandée et disponible affichées sur la même ligne. Son détail consulte séparément le stock serveur par emplacement à l'ouverture explicite. Le module est désactivé par défaut.

## Guide d'utilisation

1. Activer Sales Order Quick Stock HUD dans les modules RaccoDeck, puis ouvrir une commande client ou un devis.
2. Lire le badge « Page avail » / « Dispo affichée » sous l'article, puis cliquer dessus ou l'activer au clavier pour ouvrir le détail. Le stock serveur apparaît au-dessus des observations de page, avec ses unités et sa date de lecture. Choisir un emplacement si aucun ne peut être identifié automatiquement ; Actualiser relit le serveur. Fermer avec le bouton ou Échap.
3. Désactiver le module pour retirer ses badges. Les quantités et les champs NetSuite restent inchangés.

## Lecture et fiabilité des données

Le document et les sous-listes proviennent de NetSuiteUiAdapter. Le lecteur traite les tableaux natifs de la sous-liste item, dont l'ancien item_table, jusqu'à 500 lignes admises et 100 candidats de sous-listes. Il accepte les identifiants de champs explicites et les en-têtes EN/FR reconnus. Les colonnes vides gardent leur position ; les décorations de numérotation RaccoDeck sont exclues. Une colonne personnalisée libellée Available n'établit pas une disponibilité native. Les colonnes dupliquées, les bandes d'en-têtes ambiguës et les cellules fusionnées ne donnent pas lieu à une estimation d'offset.

Les valeurs courantes des éditeurs visibles sont lues ; les contrôles masqués, les tableaux imbriqués et les annotations d'extension sont exclus. Les scalaires suivent la langue de la page, indépendamment de la langue de RaccoDeck. Sans langue explicite, 1,234 reste ambigu. Les inputs HTML de type number exposent leur valeur décimale canonique.

Les en-têtes natifs de forme `columnheader_item_quantityavailable` sont reconnus uniquement dans cet espace de noms, sans écraser une métadonnée personnalisée explicite. La colonne `inventorylocation` (ou le libellé anglais natif Inventory Location) est distincte de la classification Location et prend priorité lorsqu'elle existe. Si elle est vide, masquée, ambiguë ou contradictoire, son emplacement reste inconnu sans repli sur la classification. À défaut de colonne Inventory Location, la colonne Location reste utilisable. Les identifiants stables fonctionnent aussi en français ; aucun libellé français non vérifié d'Inventory Location n'est supposé. Des unités vides restent inconnues.

La disponibilité exige une demande finie non négative et une disponibilité finie. Une demande positive avec disponibilité nulle ou négative indique une rupture dans les valeurs affichées ; une disponibilité inférieure à la demande indique une couverture partielle. Le solde négatif est conservé et ne couvre aucune unité. Une demande nulle ne crée pas de reliquat. Aucun zéro ni stock disponible n'est déduit d'une quantité physique ou réservée.

Le libellé et les liens natifs servent à détecter les changements de contexte, jamais à fabriquer un identifiant interne. La provenance indique netsuite-dom, la date de lecture locale et un état estimé, incomplet ou périmé. Cette date n'est pas la date d'actualisation du stock serveur. Une donnée inconnue ou périmée ne produit pas d'état favorable.

## Interface et coexistence

### Stock serveur partagé

HUD et Stock Lens utilisent le même service de lecture. Deux opérations typées ponctuelles vérifient d'abord le compte, l'utilisateur et le rôle via `N/runtime`, puis lisent des requêtes fixes paramétrées avec `N/query`. Seul le `require` natif du document propriétaire, ou d'une iframe Classic existante précisément corrélée, est admissible. Aucun chargement de page edit, iframe créée, bootstrap historique ou repli REST n'est effectué. Sans runtime natif, la lecture est indisponible.

L'identité article vient d'un lien natif same-origin item/invtitem ou d'un contrôle natif explicite d'ID, jamais du nom affiché. L'emplacement identifié n'est sélectionné que s'il figure dans les résultats. Pour une transaction enregistrée en consultation, une clé de ligne native permet une résolution ciblée ; sans cette clé, toutes les lignes candidates de cet article doivent partager le même emplacement effectif. Une colonne Inventory Location présente vide ou ambiguë interdit le repli automatique. Les lignes non enregistrées en édition ne sont pas résolues par cette recherche : les observations de page et le choix manuel des vrais emplacements restent disponibles.

La source `AggregateItemLocation` expose les quantités base par emplacement accessibles au rôle : disponible, physique, réservé, commandé, en transit et en reliquat. Les valeurs nulles ou absentes restent inconnues ; un refus de permission, une source non prise en charge, une expiration et une liste vide ne signifient jamais zéro. La lecture est plafonnée à 1 000 emplacements avec une ligne sentinelle supplémentaire ; les doublons, y compris à la frontière, sont retirés et la couverture est signalée partielle. Aucun total toutes-localisations n'est présenté comme livrable.

Les métadonnées Item/UnitsTypeUom sont séparées des quantités. Les conversions stock, vente et achat sont vérifiées indépendamment contre le même type d'unité et une base unique de facteur 1. Le sélecteur propose uniquement les conversions prouvées, avec leur facteur ; sinon les quantités base restent disponibles. Sur une commande client, l'unité de vente par défaut de l'article est présélectionnée si elle est vérifiée. Ce défaut n'établit pas l'unité effective de la ligne. Les sous-flux et débordements de conversion restent inconnus. La demande et le réservé de la ligne ne modifient jamais le disponible serveur.

Le cache est uniquement en mémoire : trois minutes depuis la lecture et 50 articles par document/contexte. Le contexte natif est revérifié avant chaque réutilisation. Les requêtes simultanées ne sont mutualisées que pour le même article et la même consultation/clé de ligne afin de ne pas mélanger les résolutions d'emplacement. Actualiser ignore le cache et conserve les choix d'emplacement et d'unité encore valides. Aucun polling ni lecture déclenchée par une mutation de ligne ou l'aperçu Item natif. Après trois minutes, la carte conserve la dernière lecture datée et signale qu'elle doit être actualisée. Un contexte invalidé retire les données. Fermer, désactiver ou naviguer rend les réponses tardives inéligibles ; cela n'annule pas une requête NetSuite synchrone déjà partie. Un changement de session silencieux pendant qu'une carte reste ouverte n'est pas surveillé en continu.

« Tous les emplacements affichés » totalise séparément chaque métrique sur les emplacements retournés accessibles au rôle. Le total exige une lecture complète, non vide et une valeur finie pour chaque emplacement ; sinon il est marqué incomplet avec sa couverture. Les bases sont additionnées avant conversion. « Non renseigné » indique une valeur absente de la source, jamais un zéro déduit. Le total n'établit ni un stock global exhaustif du compte, ni son utilisation possible sur cette transaction ou dans cette filiale.

### Carte et observations de page

Le badge compact est placé dans la cellule d'article effectivement reconnue, dans un Shadow DOM avec marqueurs propriétaires, SVG et tokens Redwood. Le libellé reste absent du texte natif lu par les captures de tableaux, les exports et Stock Lens. Le libellé court et la quantité complète forment des groupes insécables ; les retours à la ligne se font entre ces groupes. Les états connus conservent les quantités signées et décimales ; l'état neutre indique une valeur inconnue. Le bouton natif possède un nom accessible complet. Son détail non modal précise les quantités lisibles, l'emplacement sélectionné, les unités et la date de lecture.

Les informations détaillées s'ouvrent par clic ou activation clavier du bouton ; le badge et le bouton ne dupliquent plus ce contenu dans une infobulle de navigateur. Si Stock Lens est également actif, son panneau fondé uniquement sur le libellé de cette même cellule laisse place au HUD. Stock Lens reste disponible ailleurs et redevient disponible sur cette cellule après retrait du HUD. Les titres, liens et aperçus natifs NetSuite restent inchangés.

Le détail utilise les SVG et tokens Redwood en clair/sombre. Le nom long est tronqué visuellement mais conservé dans la description accessible. Le stock serveur daté est distinct des observations de page et ne garantit pas la livraison. La largeur cible est de 480 px, ou 860 px lorsque le tableau des emplacements est déplié, dans la limite de la fenêtre. Sur petit écran, le tableau défile dans son propre conteneur et sa colonne d'emplacement reste figée. Les observations de page invalidées gardent leur état inconnu ; l'expiration du cache serveur conserve une dernière lecture explicitement datée, à actualiser.

Le badge et le détail utilisent le thème effectif de la cellule et suivent les changements EN/FR sans modifier le focus ou les valeurs des champs natifs. Le détail utilise le gestionnaire d'overlays partagé, qui arbitre Échap avec les modales et contient temporairement les étiquettes natives susceptibles de le recouvrir. La fermeture restitue le focus au bouton seulement si l'interface du HUD le détenait encore. Aucun z-index local n'est défini ; les styles du tableau, des colonnes fixes et des liens Stock Lens restent inchangés. Le HUD ne constitue pas une promesse de disponibilité livrable.

Le détail évite les rectangles visibles des infobulles natives de sous-liste et des aperçus d'article UIF sans les modifier. Il découvre les conteneurs `uir-machine-tooltip` et les aperçus `Popover` à rôle `tooltip`, flottants et ancrés, ajoutés directement sous `body` après l'ouverture. Leur reconnaissance utilise les attributs sémantiques natifs, sans dépendre des identifiants ou classes UIF générés. Il suit leurs remplacements et restitue le placement normal à leur retrait. Cette découverte observe uniquement la liste des enfants directs de `body`, sans attributs ni sous-arbre ; le bruit des formulaires, les descendants ajoutés ailleurs et les surfaces propriétaires sont ignorés. Au plus 64 candidats sont examinés par lot regroupé, avec huit conteneurs suivis et mesurés simultanément. Les anciennes infobulles `uir-machine-tooltip` imbriquées déjà admises à l'ouverture restent prises en compte ; leur découverte tardive ne fait pas partie de ce contrat.

Le placement essaie d'abord au plus deux passes de 361 positions à hauteur normale : avec marge, puis sans marge pour un passage étroit. Si nécessaire, il recherche une bande verticale libre sur au plus 35 positions horizontales et neuf bandes par passe, avec deux passes bornées. Seule la hauteur maximale de notre carte est réduite, en conservant une zone défilable d'au moins 240 pixels (ou la hauteur naturelle si elle est plus petite). La hauteur mesurée est revérifiée ; le focus et le défilement sont préservés, et la limite normale revient au retrait de l'infobulle. Aucun style natif n'est modifié.

L'opacité est vérifiée sur au plus 32 niveaux d'ascendance ; une chaîne plus profonde n'établit pas un obstacle visible. Les changements de contenu, de visibilité ou de style des conteneurs suivis sont regroupés et traités uniquement tant que le détail reste ouvert. Fermeture, retrait de ligne, changement de route et désactivation retirent les observateurs et la minuterie. Sans collision, le placement habituel est conservé ; si aucune zone utilisable n'existe, notamment lorsqu'un obstacle occupe tout l'écran, ce placement et sa largeur restent inchangés et un recouvrement peut subsister. Les changements d'ancêtre et les animations sans mutation du conteneur ne sont pas suivis en continu.

Les aperçus UIF sont suivis dès leur préparation hors écran (`data-anchor="false"`), puis lors de leur ancrage visible (`data-anchor="true"`). Le même conteneur reste observé entre ces deux états : sa préparation ne déplace pas la carte, son apparition déclenche le placement et son retour hors écran restitue le placement normal. Seules ces deux valeurs natives reconnues sont admises ; les autres attributs de la famille et les bornes de suivi restent requis.

## Actualisation et invalidation

Les événements input/change pertinents et les mutations natives passent par un seul debounce de 120 ms et le bus d'observation partagé. Les tableaux chargés tardivement ou remplacés sont redécouverts. Les mutations du HUD ne relancent pas sa propre lecture ; un résultat inchangé conserve son hôte.

Un changement d'article, de lien d'article, d'emplacement effectif ou d'unités invalide l'ancienne observation. Le type de source d'emplacement fait partie du contexte, même si son texte reste identique. Quand Inventory Location est présente, une modification de la classification Location de la ligne ou du corps n'invalide pas ce contexte de stock. Dans les autres cas, Location de corps conserve son rôle d'invalidation. Tant que la cellule ou la valeur disponible n'a pas changé, le HUD reste inconnu. Une nouvelle observation du DOM permet uniquement une nouvelle comparaison locale. Une actualisation serveur qui conserve strictement la même cellule et le même texte n'est pas prouvable : le statut peut rester inconnu jusqu'au renouvellement de la ligne ou de la page.

Le runtime ne récupère jamais d'anciennes quantités depuis un cache. L'interface LRU reste disponible pour les consommateurs existants avec sa durée d'expiration ; le paramètre de cache du lecteur reçoit seulement le scan courant, indexé par route, ligne et contexte. Deux articles de même nom ne partagent pas une observation.

## Nettoyage et limites

Désactivation et changement de route retirent les badges, détail ouvert, thèmes, écouteurs, abonnement de langue, observation et minuterie. Les traitements différés vérifient la portée, l'URL exacte, le document et son éventuel iframe. Une ligne devenue vide, masquée ou non admissible perd son annotation et son détail. Aucun champ, réglage utilisateur ou enregistrement NetSuite n'est modifié.

Le stock serveur reflète les lignes accessibles au rôle au moment de la lecture, sans preuve de date de modification du stock, d'exhaustivité de tous les emplacements du compte, de droits de livraison ou de disponibilité livrable. Un emplacement absent n'implique pas un stock nul. Les requêtes successives ne constituent pas un snapshot transactionnel atomique. Le lecteur de page ne traite pas les grilles JET non tabulaires ; aucun support Next généralisé n'est déduit d'une iframe Classic admissible. Un libellé tel que licence ne prouve pas un article non stocké.

## Acceptance et UAT

Les tests synthétiques couvrent les états connus/inconnus/périmés, les zéros, les parsings EN/FR, les éditeurs, les ambiguïtés, l'export HTML/XLSX, Stock Lens, les événements et mutations, l'invalidation de contexte, le changement de route et le nettoyage. Ils ne qualifient pas le stock d'un compte réel ni le rendu du navigateur installé.

Les [tests du receiver stock réel](../../../tests/stock-inventory-reader.test.ts), du [service partagé](../../../tests/stock-inventory-service.test.ts) et des [interfaces/identités](../../../tests/stock-inventory-ui.test.ts) exercent les contrats empaquetés et leurs frontières avec des modules NetSuite synthétiques. Ils ne remplacent pas la qualification du build installé, du compte/rôle et du rendu visuel.

Recette à exécuter sur chaque profil déclaré. Classic, Redwood et Next restent needs-uat.

- Activer le HUD avec export et Stock Lens ; comparer les valeurs et les raisons aux cellules natives.
- Vérifier le collage dans Excel et le fichier XLSX sans annotation du HUD.
- Changer le contexte uniquement dans une fixture autorisée ; vérifier que les anciennes valeurs deviennent inconnues sans affecter les autres lignes.
- Vérifier le thème, les colonnes fixes et le nettoyage après désactivation : aucun badge résiduel, aucune valeur native modifiée.

Tests : [moteur et présentation](../../../tests/sales-order-quick-stock-hud.test.ts), [fiabilité et coexistence](../../../tests/sales-order-quick-stock-hud-reliability.test.ts), [en-têtes natifs et détail accessible](../../../tests/sales-order-quick-stock-hud-v2.test.ts), [carte structurée EN/FR et valeurs inconnues](../../../tests/sales-order-quick-stock-hud-detail-card.test.ts), [placement face aux infobulles natives](../../../tests/sales-order-quick-stock-hud-tooltip.test.ts). Les tests de la carte vérifient sa structure, ses valeurs, les quatre combinaisons langue/thème et la largeur calculée ; ils ne prouvent pas son rendu pixel, son contraste calculé ou son absence de débordement dans un navigateur réel.

## Crédits

Inspirations et contributeurs restent déclarés dans les métadonnées du module.
