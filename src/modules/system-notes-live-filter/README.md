# System Notes Live Filter

Instant client-side audit filter and real-time inspector for NetSuite System Notes sublists.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, l'onglet *System Notes* (Historique système) consigne chaque création, modification et suppression de valeur sur les fiches d'enregistrements (clients, fournisseurs, commandes, factures, configurations) :
- Sur les enregistrements actifs de longue date, la sous-liste peut comporter des centaines, voire des milliers de lignes de notes système paginées.
- Rechercher qui a modifié un champ spécifique (ex: *Terms*, *Credit Limit*, *Tax Item*) ou identifier les modifications apportées par un utilisateur précis requiert des clics répétitifs et une navigation fastidieuse.
- Les filtres natifs de sous-liste rechargent fréquemment la page ou souffrent d'une ergonomie rigide sans recherche textuelle instantanée.

### Solution RaccoDeck
Le module `system-notes-live-filter` injecte une barre d'audit réactive directement au-dessus de la sous-liste des System Notes :
- **Recherche plein texte instantanée (temps réel)** : filtre les lignes en direct au fil de la frappe à travers les 7 colonnes (Date, Utilisateur, Contexte, Type, Champ, Ancienne valeur, Nouvelle valeur).
- **Filtres déroulants dynamiques** : extraction automatique des champs et utilisateurs uniques présents dans la sous-liste pour un filtrage ciblé en un clic.
- **Isolation Shadow DOM & Respect z-index** : composant entièrement encapsulé en Shadow DOM pour bannir toute pollution CSS avec l'interface hôte.
- **Restauration Zero-Leakage** : un bouton de réinitialisation restaure instantanément la visibilité de toutes les lignes natives sans rechargement de page.
- **Standard Visuel Oracle Redwood** : 100% vectoriel avec l'icône SVG Redwood native `filter`, éliminant tout émoji résiduel.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Traçage des déclenchements de scripts User Event et des modifications automatiques | Identification immédiate des champs impactés lors des tests |
| **Admin** | Audit de sécurité sur les changements de rôle ou de permissions | Détection instantanée des actions d'un administrateur précis |
| **Consultant** | Analyse des discordances de paramétrage post-déploiement | Localisation en quelques secondes de la date et de l'auteur d'un changement |
| **Finance** | Rapprochement des modifications de conditions de paiement et limites de crédit | Contrôle interne accéléré lors des audits annuels |
| **Power-User** | Suivi des changements d'adresses de livraison ou de statuts de commandes | Gain de temps considérable au quotidien sans navigation complexe |
| **Support** | Dépannage des tickets utilisateurs sur des valeurs écrasées | Visualisation directe de l'historique chronologique d'un champ |

---

## 3. Guide d'Utilisation & Workflow

1. **Accès aux System Notes** : ouvrir une fiche enregistrement NetSuite (ex: commande, client ou facture) et se rendre sur l'onglet `System Information > System Notes`.
2. **Affichage de la barre** : la barre d'audit `Live Audit Filter` apparaît automatiquement au-dessus du tableau avec son icône SVG Redwood `filter`.
3. **Recherche instantanée** :
   - Saisir un mot-clé (nom d'utilisateur, libellé de champ, date ou valeur) dans le champ de recherche textuelle.
   - Les lignes non concordantes sont masquées instantanément, et le compteur de correspondances s'ajuste en temps réel.
4. **Filtrage par liste** :
   - Sélectionner un champ spécifique dans le menu déroulant *All Fields*.
   - Sélectionner un utilisateur spécifique dans le menu déroulant *All Users*.
5. **Réinitialisation & Touche Escape** :
   - Appuyer sur la touche `Escape` dans le champ de saisie pour effacer la recherche rapide.
   - Cliquer sur le bouton `Reset` pour restaurer l'affichage de l'ensemble des lignes de notes système.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Hôte Shadow DOM** : conteneur `div#nsp-sysnotes-filter-toolbar` rattaché avec `attachShadow({ mode: 'open' })` pour garantir l'étanchéité des styles.
- **Budgets de ressources** :
  - **Requêtes réseau** : 0 requête réseau (filtrage purement client sur les éléments du DOM déjà chargés).
  - **Budget mémoire** : mise en cache locale des sélecteurs de lignes sans duplication d'objets lourds.
  - **Nettoyage automatique** : à la désactivation du module (`onDisable`), l'observateur de mutations est déconnecté, la barre est retirée du DOM, et l'affichage inline (`display: ''`) de toutes les lignes du tableau est réinitialisé.
- **Conformité visuelle** : icône vectorielle SVG Redwood native `filter`. Aucun caractère émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer vers une commande ou fiche client sous interface Classic : `/app/common/entity/custjob.nl?id=...`.
2. Cliquer sur l'onglet `System Information` puis `System Notes`.
3. Observer la barre `Live Audit Filter` insérée directement au-dessus du tableau `.uir-machine-table`.
4. Vérifier que la typographie s'intègre harmonieusement sans décaler les colonnes natives du tableau.

### [Redwood] — Interface Moderne Oracle Redwood
1. Naviguer sur un enregistrement sous thème Redwood.
2. Constater les styles modernes de la barre d'audit : fond `#f8fafc`, bordures douces `#cbd5e1`, angles arrondis 6px, bouton `Reset` et icône vectorielle Redwood `filter`.
3. Taper une lettre dans la recherche : vérifier la fluidité instantanée sans à-coup graphique (*zero flicker*).

### [Next] — Interface SuiteExperience / Next
1. Ouvrir une fiche sous l'interface Next.
2. Vérifier que le Shadow DOM protège la barre contre les règles CSS globales de Next.
3. Vérifier que la sélection d'options dans les listes déroulantes ne provoque pas de saut de défilement (*scroll jump*).

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Tester le filtrage combiné : sélectionner un champ spécifique dans le menu *All Fields* et taper un mot-clé dans la zone de texte.
2. Vérifier que seules les lignes satisfaisant simultanément les deux critères demeurent visibles.
3. Vérifier que le statut en fin de barre indique précisément le nombre de lignes filtrées (ex: *"Showing 3 of 45 changes"*).

### [Common] — Essais Fonctionnels Transversaux
1. **Validation du Reset** : appliquer un filtre qui masque toutes les lignes. Cliquer sur `Reset` : constater que toutes les lignes réapparaissent immédiatement.
2. **Validation de la touche Escape** : taper une chaîne dans le champ de recherche, puis appuyer sur la touche `Escape` : le champ est vidé et le focus est libéré.
3. **Zero-Leakage** : désactiver l'extension ou le module : vérifier que l'élément `#nsp-sysnotes-filter-toolbar` est supprimé du DOM et que toutes les lignes masquées repassent à leur visibilité d'origine.
