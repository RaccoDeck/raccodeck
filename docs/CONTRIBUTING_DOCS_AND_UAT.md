# Guide de Contribution : Plateforme Documentaire & Recette UAT (RaccoDeck)

Ce guide s'adresse aux **rédacteurs techniques open source**, aux **testeurs QA** et aux **consultants NetSuite** souhaitant documenter une fonctionnalité ou concevoir des cahiers de recette (UATs) sans avoir besoin de manipuler le code TypeScript de l'extension.

---

## 1. Philosophie : "Documentation-as-a-Platform"

RaccoDeck est conçu comme une plateforme modulaire unifiée remplaçant des dizaines de petites extensions isolées.
Dans cette même logique, la documentation et les UATs fonctionnent comme une **plateforme collaborative** :
- **Découplée du code** : Tout est rédigé en Markdown standard dans le fichier `README.md` de chaque module (`src/modules/<module-id>/README.md`).
- **Single Source of Truth** : Le contenu rédigé alimente automatiquement à la fois :
  1. La documentation en ligne sur GitHub.
  2. L'onglet interactif **Guide & UAT** embarqué dans l'extension (`Options > Guide & UAT`), visible directement par l'utilisateur et le testeur dans NetSuite.
  3. La matrice de couverture et d'acceptation du projet (`docs/UAT_MATRIX.md`).
- **Vérifiée par outillage automatique** : Un linter (`npm run docs:check`) valide en continu la conformité et calcule le niveau de maturité documentaire de chaque module.

---

## 2. Taxonomie Officielle des Personas NetSuite

Chaque fonctionnalité de RaccoDeck doit répondre aux besoins d'un ou plusieurs profils d'utilisateurs NetSuite bien identifiés :

| Identifiant Persona | Intitulé Français | Intitulé Anglais | Rôle & Besoins Clés | Icône Redwood |
| :--- | :--- | :--- | :--- | :---: |
| `developer` | **Développeur SuiteScript** | SuiteScript Developer | Développement, débogage SuiteScript 2.1, logs d'exécution, requêtes SuiteQL, inspection des IDs techniques. | `Code2` |
| `admin` | **Administrateur NetSuite** | NetSuite Administrator | Gestion des rôles, permissions, déploiements de scripts, workflows, audit des accès, configuration système. | `ShieldCheck` |
| `consultant` | **Consultant Fonctionnel / ERP** | Functional / ERP Consultant | Paramétrage des formulaires, optimisation des processus métier, personnalisation des vues, accompagnement utilisateur. | `Briefcase` |
| `finance` | **Finance & Comptabilité** | Financial Controller / Accountant | Saisie comptable, journaux, réconciliations, exports financiers et légaux, audit trail, contrôles de clôture. | `Calculator` |
| `power-user` | **Power User / Opérations** | Power User / Operations | Saisie rapide au quotidien, navigation accélérée, raccourcis clavier, recherche rapide, confort visuel. | `Zap` |
| `support` | **Support & Diagnostic Helpdesk** | Support & Diagnostic Helpdesk | Reproduction d'incidents, diagnostic de bugs, inspection de session, identification rapide des champs. | `LifeBuoy` |

---

## 3. Échelle de Maturité des Modules (*Maturity Ladder*)

La couverture documentaire ne prouve aucune exécution de test ni qualification live :

- **Bronze (Documentation partielle)** : La fiche est absente, générique ou incomplète. Ce niveau ne déduit pas l'existence de tests unitaires.
- **Silver (Usage documenté)** : L'intention, les personas et les étapes d'utilisation sont réellement renseignés dans la fiche.
- **Gold (Scénarios documentés)** : La fiche Silver contient aussi des scénarios et une vérification prévue du nettoyage. Ces étapes restent à exécuter.
- **Platinum (Libellé historique)** : Cette valeur conservée pour compatibilité ne constitue pas une certification et n'est pas produite par le générateur documentaire.

Le support déclaré, les cases cochées et la provenance déclarée ne remplacent pas
des receipts concordants pour la source, build, navigateur et profil concernés.
Une étape non cochée reste non validée. Une recette synthétique ne qualifie pas
une session NetSuite authentifiée.

---

## 4. Structure Type d'une Fiche Module (`README.md`)

Chaque fichier `src/modules/<module-id>/README.md` doit respecter les 6 sections standard ci-dessous :

```markdown
# [Nom du Module / Nom Usuel]

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Description précise de la friction rencontrée dans NetSuite natif.
- **Solution RaccoDeck** : Ce que le module apporte et comment il facilite la vie de l'utilisateur.

## 2. Personas Cibles
- **[Nom du Persona]** : Bénéfice concret pour ce profil.
- **[Nom du Persona 2]** : ...

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | Inconnu / non qualifié | Décrire les modes visés, puis référencer les preuves disponibles |
| **Interfaces NetSuite** | Inconnu / non qualifié | Distinguer Classic, Redwood et Next ; ne pas inventer de validation |
| **Types d'enregistrements** | Inconnu / non qualifié | Déclarer les types visés et les exclusions |
| **Contexte de Frame** | Inconnu / non qualifié | Décrire document principal et iframes réellement vérifiés |

## 4. Guide d'Utilisation
- **Activation & Emplacement** : Comment l'activer dans les Options et où le trouver dans NetSuite.
- **Fonctionnement nominal** : Étapes d'utilisation courante, raccourcis clavier associés.
- **Options & Personnalisation** : Détail des paramètres modifiables dans Options si applicable.
- **Limites & Précautions** : Comportement dans les cas particuliers (pages non supportées, droits restreints).

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser des données de démo (ex: Client `ACME Corp`, Commande `SO-TEST-001`).
- **Dépendance d'Interface & Isolation DOM/CSS** :
  - *Module DOM/CSS Dépendant* : Mentionner les sélecteurs ciblés et spécificités de rendu.
  - *Module Command Center / Workbench Isolé* : Le style d'origine est moins restrictif, sauf si le module scrappe des données du DOM hôte (ex: `currentRecord`, tableaux de résultats).
- **Checklist "For Dummies" par Style d'UI NetSuite** :
  - **[Général / Command Center]** : Raccourcis, ouverture palette, export JSON/CSV (identiques sur toutes les pages).
  - **[Classic]** : Vérifications spécifiques sur Classic UI (sélecteurs `#main_form`, tables de sous-listes natives).
  - **[Redwood]** : Vérifications spécifiques sur Redwood UI (composants Oracle JET `oj-*`, popovers d'en-tête, thème).
  - **[Next]** : Vérifications spécifiques sur NextService / FSM (iframes de formulaire, communication inter-frames).
- **Scénario UAT-01 : Flux Nominal (Happy Path)** :
  1. Étape 1 [Classic / Redwood / Next] -> Résultat attendu.
  2. Étape 2 -> Résultat attendu.
- **Scénario UAT-02 : Cas Limites & Erreurs (Edge Cases)** :
  1. Cas limite (ex: champ en lecture seule, absence de droits) -> Résultat attendu.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Fermeture du panneau ou désactivation du module -> Vérifier que tous les éléments injectés (DOM, styles, écouteurs) sont immédiatement retirés sans rechargement de page.
- **Pass Criteria (Critères de succès)** : Conditions impératives de validation.
- **Fail Signals (Signaux d'échec)** : Comportements anormaux disqualifiants (gel, collision CSS, résidus).

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : [Nom de l'extension d'origine / Auteur] (référencé dans `module.inspirations.ts`).
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome respectant les standards Redwood d'Oracle, le registre d'ancres et l'isolation Shadow DOM. Aucun code propriétaire n'a été copié.
```

---

## 5. Règles Impératives de Sécurité et de Confidentialité UAT

Lors de la rédaction ou de l'exécution des tests d'acceptation :
> [!IMPORTANT]
> **Règle absolue : Zéro Donnée Réelle / Zéro PHI / Zéro PII**
> - Ne jamais inclure de noms réels d'entreprises, de clients, d'employés, de montants financiers réels ou d'adresses emails sensibles dans les fiches ou les captures d'écran.
> - Toujours utiliser des identifiants génériques de démo (`ACME Corp`, `John Doe`, `test@example.com`).
> - Ne jamais déclencher d'opération d'écriture destructrice (Delete, Cancel Order, Submit) sur un compte NetSuite sans plan d'écriture explicite approuvé.
> - Les tests de lecture seule sont la règle par défaut.

---

## 6. Commandes CLI Utiles pour les Contributeurs

Depuis le dossier `raccodeck` :

```bash
# Vérifier les fiches et la fraîcheur des deux projections, sans les réécrire
npm run docs:check

# Vérifier directement toutes les sorties du générateur sans écriture
node tools/generate-module-guides.mjs --check

# Compiler les fiches documentaires pour alimenter l'extension et mettre à jour la matrice UAT
npm run docs:generate

# Lancer l'extension dans Chrome pour tester l'onglet Guide & UAT en direct
npm run dev:chrome
```

`docs:generate` écrit les projections ; relire leur diff avant validation Git.
`docs:check` et `--check` signalent chaque sortie absente ou périmée et la commande
de régénération. Ils ne réparent pas les fichiers pendant une vérification.
