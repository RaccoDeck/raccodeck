# Search Formula Autocomplete

Suggestions de jetons Formula à partir d’un catalogue natif attesté, avec insertion auditée dans le brouillon non enregistré.

## 1. Intention & Problème Résolu

Le module aide à retrouver les identifiants exacts d’une formule sans inventer de champs ni modifier leur casse. Il conserve le profil historique : éditeur `#formula` et catalogue unique `.ns-dropdown[data-name="field"][data-options]`. Les jointures restent limitées aux valeurs natives explicitement fournies à ce profil et aux réponses du point d’entrée Formula `formulajoin`.

La première correction SS-02 du lot du 24 octobre 2026 traite la découverte tardive et les limites du cycle de vie. Elle ne clôt pas le gap ni la recette native.

Le champ partagé Results `rfformula` est découvert lorsqu’il est monté, visible et qualifié par le service commun : identifiant et nom exacts, formulaire `returnfields_form` et machine `returnfields_splits`. Le contexte vient d’un unique `searchtype` public dans l’URL ou, lorsque ce paramètre est absent, du lien Search natif visible et unique dans le menu contextuel de l’en-tête observé. Le lien doit rester de même origine, sur la route de recherche attendue, sans propriétaire RaccoDeck ni type ambigu ; un conflit avec le type explicite est refusé. Le module demande ensuite le formulaire Formula natif avec la constante `formula=1`, puis ses catalogues de jointure. Seul le type est repris : aucun identifiant, filtre ou texte du brouillon n’est envoyé. La vraie URL de la page reste la cible de l’audit. Les champs simples/custom et les jetons enfants restent exacts ; les entrées vides et les groupes de navigation ne deviennent pas des jetons. La forme des réponses HTTP et l’expérience installée restent à recevoir sur NetSuite réel.

Si le contexte public manque, si la source est ambiguë ou si une réponse ne satisfait pas le contrat natif, le module affiche l’état indisponible. Il ne déduit pas le type depuis un titre ou des champs cachés. Les identifiants de colonnes `rffield`, notamment `Account_BALANCE` et `SN_SystemNote_DATE`, ne prouvent pas des jetons Formula : aucune suppression de préfixe, conversion de séparateur ou mise en minuscules ne les transforme en suggestions. L’ouverture manuelle d’un dialogue natif n’est pas un prérequis du nouveau chemin Results.

## 2. Personas Cibles

| Persona | Usage |
| --- | --- |
| Développeur | Retrouver un jeton exact pendant la rédaction d’une formule. |
| Administrateur / consultant | Insérer un jeton observé dans un brouillon, avec une trace d’audit. |

## 3. Guide d’Utilisation & Workflow

1. Activer explicitement le module selon les contrôles existants de l’extension.
2. Ouvrir un éditeur Formula pris en charge. L’éditeur peut être monté après le chargement de la page ; le focus et la saisie relancent sa découverte.
3. Saisir `{`, puis une partie du nom. Le filtrage ignore la casse ; le jeton affiché et inséré conserve exactement la valeur native du catalogue.
4. Si le catalogue est absent, ambigu ou non attesté, lire l’état indisponible. Aucune suggestion de remplacement n’est fabriquée.
5. Sélectionner une suggestion. L’intention d’audit doit être stockée avant toute modification du texte ou de la sélection native ; le service commun remplace ensuite le fragment saisi.
6. Si le brouillon, la sélection, l’éditeur, sa cellule, son formulaire ou la route change, l’opération obsolète ne doit pas être présentée comme réussie. Un audit final en attente, un effet natif partiel ou un résultat devenu obsolète bloque les insertions suivantes pour cette génération de page et demande une vérification.
7. Échap, le focus hors de l’éditeur ou un clic extérieur ferme les suggestions. La désactivation retire les écouteurs, l’état et l’overlay possédés par le module.

L’insertion modifie seulement le brouillon DOM via le service audité existant. Elle ne déclenche ni Save, ni Run, ni Preview et ne prouve pas l’acceptation native d’une ligne Results.

## 4. Architecture & Budgets de Ressources

- Le document provient de `NetSuiteUiAdapter`. La cible est redécouverte par le lecteur commun `findUniqueFormulaDraftTarget` ; aucune sélection arbitraire du premier champ Formula.
- Les événements `focusin` et `input` sont délégués au document possédé. Les champs remplacés ne conservent aucun écouteur individuel.
- La route courante vient de `Document.location.href` et doit rester identique à la route d’ouverture. Le contexte de cycle de vie mis en cache ne remplace pas cette lecture.
- Le catalogue est borné à 5 000 options, avec au plus 50 requêtes enfants de même origine. Chaque lecture réseau vérifie URL finale, redirection, statut et type HTML, limite le flux à 2 000 000 octets et expire après 12 secondes. Le parseur détaché ne monte ni n’exécute le HTML reçu.
- Une acquisition en vol appartient à un snapshot complet : les événements identiques partagent sa promesse ; une nouvelle cible, valeur ou sélection annule son prédécesseur. Après adoption, les données parsées restent liées au même propriétaire structurel et peuvent servir au filtrage pendant la saisie sans recharger les jointures. Chaque menu et insertion garde son propre snapshot exact de valeur/sélection. La désactivation annule les requêtes et libère les écouteurs.
- Quand le contexte vient de l’en-tête, le snapshot conserve le document, son URL de base, l’ancre Search exacte et ses URL brute/résolue. Les liens de navigation voisins ne deviennent pas des sources Search. Le remplacement ou la modification de la source ou de l’URL de base invalide chargement, réemploi, menu et insertion, y compris pendant l’attente de l’audit.
- Le menu utilise un bail `overlay-layer-manager`. Ses écouteurs sont libérés à chaque fermeture, y compris quand des lignes détachées restent référencées ailleurs.
- Sur Results, l’état est un hôte possédé adjacent à `returnfields_splits` : aucune ligne n’est ajoutée à la machine native, y compris après le remplacement d’un ancien éditeur Formula.
- Le snapshot du menu est vérifié avant l’action. Le service commun conserve ensuite la valeur, la sélection, les propriétaires et le document pendant l’audit et les événements natifs. Fermer le menu après le choix ne révoque pas à lui seul l’opération déjà engagée.
- Aucun changement de permission, de valeur d’activation par défaut ou de pont d’écriture n’est introduit.

## 5. Recette Prévue et Limites de Preuve

Les tests locaux ciblés couvrent découverte tardive, refus des sources ambiguës, acquisition/coalescence/annulation, réemploi du catalogue pendant la saisie et cleanup. Les insertions standard/custom/jointure issues de requêtes traversent le vrai module et le service d’insertion audité, avec vérification de valeur/caret et absence de répétition. Les cas d’audit différé et de cible obsolète restent distincts de la preuve native. Les réponses réseau sont des fixtures contractuelles ; seule la frontière de stockage d’audit est simulée dans les cas d’insertion asynchrones.

Les corrections des anciennes fixtures donnent explicitement la route de recherche au document natif simulé : elles ne démontrent pas un navigateur connecté ni un compte NetSuite.

### [Classic] — Scénarios à exécuter

1. Vérifier le profil historique `#formula` avec un catalogue natif observé : casse exacte, jointures, emplacement du menu et fermeture.
2. Sur Results avec contexte public attesté, monter tardivement `rfformula`, saisir `{` et vérifier les jetons standard/custom/jointure, leur insertion auditée et le bon emplacement du menu. Changer de cellule pendant le chargement ou l’audit doit invalider le travail précédent.
3. Attester séparément les réponses HTTP réelles et leur parse ; sans contexte public, vérifier l’état indisponible et l’absence d’inférence depuis `rffield`. Le cas des recherches existantes dont l’URL ne donne qu’un `id` reste à qualifier.
4. Avec les modules Formula voisins actifs, vérifier overlays, thème, focus, cleanup et absence d’effet de bord.
5. Les validations natives Save/Run/Preview et l’acceptation d’une ligne exigent leur plan explicite ; elles n’ont pas été exécutées par cette correction.

### [Redwood] / [Next]

La découverte du document et les fixtures existantes ne certifient pas ces surfaces. La recette visuelle, les profils réels, les catalogues et l’acceptation native restent à qualifier séparément.
