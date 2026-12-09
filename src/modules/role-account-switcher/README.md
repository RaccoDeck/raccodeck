# Role & Account Switcher

Fast role and environment switcher with fuzzy search, account grouping, and instant navigation for NetSuite.

## Local stabilization 0.4.152 — not live qualified

This default-off module is classified **session**, because its explicit Next
action sends a fixed same-origin PUT. The existing activation acknowledgement
applies; saved preferences are retained. A current observed role label, live
document/trigger/URL/lifetime and enabled preference are required. Durable intent
and authorization precede HTTP. Failure retains the current page and cache;
successful HTTP only acknowledges the endpoint, not effective Next mode or page
load. Query cache removal and navigation follow acknowledgement and fresh checks.
Retirement aborts the owned request and prevents late navigation. It cannot roll
back a request already processed by the server; transport failures retain an
unknown outcome. The deadline is eight seconds. New loading/error copy is EN/FR.
Fixtures test HTTP failures, storage/audit failure, cancellation and stale scope;
authenticated Redwood/Next UAT remains deferred. The scenarios below are a plan,
not execution receipts or proof of zero conflicts.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, les consultants, administrateurs et développeurs travaillent couramment sur de multiples comptes (Production, Sandboxes SB1/SB2/SB3, Release Preview) et disposent de dizaines de rôles :
- Le menu natif de changement de rôle en haut à droite est lent à s'ouvrir, difficile à parcourir et ne propose aucun filtre de recherche instantané.
- Trouver un compte spécifique ou basculer d'un rôle Administrateur à un rôle Finance impose de faire défiler manuellement une liste interminable.
- Aucune différenciation visuelle claire n'est fournie entre environnements de production et de test dans le menu standard.

### Solution RaccoDeck
Le module `role-account-switcher` injecte une interface de bascule rapide et ergonomique :
- **Recherche plein texte instantanée** : filtrez vos rôles et comptes au fil de la frappe par nom de rôle, ID de compte ou type d'environnement.
- **Regroupement par compte & environnement** : organisation claire distinguant la Production des environnements Sandbox.
- **Raccourci clavier ultra-rapide** : ouverture en un éclair via raccourci clavier configurable.
- **Isolation Shadow DOM & Respect z-index** : menu flottant isolé avec z-index maîtrisé (< 99), n'interférant jamais avec les menus natifs.
- **Zero-Leakage** : fermeture instantanée sur touche `Escape` ou clic extérieur, sans résidu DOM.

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Bascule constante entre compte de dev et sandbox de test | Gain de 15 à 30 secondes par bascule de rôle |
| **Admin** | Navigation entre le rôle Administrateur et les rôles utilisateurs pour tests de droits | Confort de travail décuplé lors des recettes |
| **Consultant** | Gestion simultanée de multiples comptes clients | Repérage instantané du bon environnement de travail |
| **Finance** | Accès ponctuel à des filiales secondaires sans erreur d'affectation | Sécurité renforcée avec identification claire du compte |
| **Power-User** | Alternance entre rôle standard et rôle approbateur | Accès direct sans parcours des menus système |
| **Support** | Reproduction d'anomalies sous le rôle exact de l'utilisateur déclarant | Rapidité de prise en charge des incidents |

---

## 3. Guide d'Utilisation & Workflow

1. **Ouverture du sélecteur** : sur n'importe quel écran NetSuite, cliquer sur le badge de rôle en haut à droite ou utiliser le raccourci dédié.
2. **Recherche en direct** :
   - Saisir les premières lettres d'un rôle ou d'un compte (ex: `admin prod` ou `finance sb1`).
   - La liste se filtre immédiatement.
3. **Sélection & Bascule** :
   - Cliquer sur le rôle souhaité ou naviguer avec les flèches du clavier et valider avec `Entrée`.
   - NetSuite bascule immédiatement sur le compte et rôle sélectionnés.
4. **Fermeture** : presser `Escape` pour refermer le sélecteur sans changer de rôle.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Hôte Shadow DOM** : interface encapsulée en Shadow DOM pour une étanchéité stylistique absolue.
- **Budgets de ressources** :
  - **Requêtes réseau** : 0 requête externe, lecture du catalogue de rôles depuis la session active.
  - **Budget mémoire** : mise en cache bornée à 2 000 entrées maximum.
  - **Nettoyage automatique** : à la fermeture ou désactivation, le conteneur Shadow DOM est démonté et les écouteurs clavier détachés.
- **Conformité visuelle** : 100% SVG Redwood (`shield`, `search`, `check`, `close`). Zéro émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer sur NetSuite sous interface Classic.
2. Déclencher le switcher : vérifier que la liste de rôles s'affiche lisiblement au-dessus de l'en-tête natif sans décalage horizontal.

### [Redwood] — Interface Moderne Oracle Redwood
1. Accéder au sélecteur sous thème Redwood.
2. Vérifier que les cartes de rôles adoptent la charte Redwood avec pastilles d'environnement colorées (`Production` en rouge/ambre, `Sandbox` en vert/bleu).

### [Next] — Interface SuiteExperience / Next
1. Ouvrir le switcher sous interface Next.
2. Vérifier que la sélection au clavier (touches fléchées et `Entrée`) fonctionne de manière fluide.
3. Presser `Escape` : vérifier la fermeture instantanée du menu.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Taper le mot `admin` dans la barre de recherche : constater que seuls les rôles d'administration apparaissent.

### [Common] — Essais Fonctionnels Transversaux
1. **Validation d'un filtre sans résultat** : saisir une chaîne introuvable : constater le message d'absence de résultat clair.
2. **Zero-Leakage** : désactiver le module : vérifier que le menu natif de NetSuite reprend son comportement standard sans trace résiduelle.
