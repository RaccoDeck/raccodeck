# Set Preferences Finder

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : La page native *Set Preferences* (`/app/center/userprefs.nl`) contient plus d'une centaine de paramètres répartis sur 8 à 10 sous-onglets (General, Transactions, Analytics, Alerts, etc.). Retrouver une option précise (ex: *Show Internal IDs*, *Classic Theme*, *CSV Export Format*) oblige l'utilisateur à cliquer manuellement sur chaque onglet et à inspecter visuellement chaque bloc de formulaire, ce qui est chronophage et source de frustration.
- **Solution RaccoDeck** : *Set Preferences Finder* injecte une barre de recherche rapide directement en haut du formulaire de préférences. La saisie filtre instantanément tous les paramètres, indique le nombre de correspondances par onglet, active automatiquement l'onglet contenant le résultat et met en surbrillance les champs correspondants grâce à un halo visuel Redwood.

## 2. Personas Cibles
- **Administrateur NetSuite** : Ajustement rapide des préférences de session, activation des IDs internes et réglages de diagnostic.
- **Consultant Fonctionnel / ERP** : Configuration des préférences utilisateur lors des sessions de formation ou de recette client.
- **Développeur SuiteScript** : Bascule rapide des options d'exécution et de débogage côté client.
- **Power User / Opérations** : Personnalisation de l'affichage des alertes et du comportement des sous-listes.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ Edit Mode | La page Set Preferences est intrinsèquement un formulaire de modification |
| **Interfaces NetSuite** | ✅ Redwood & Classic | Compatible avec la structure tabulaire classique et les sous-onglets Redwood |
| **Types d'enregistrements** | ✅ Page Dédiée | Spécifique à `/app/center/userprefs.nl` |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Actif exclusivement sur la fenêtre principale |

## 4. Guide d'Utilisation
- **Activation & Emplacement** : Activer le module dans *Options > Modules > QoL / Navigation*. Naviguer vers *Accueil > Définir les préférences* (`Set Preferences`). Une zone de recherche Redwood stylisée apparaît au-dessus des onglets de configuration.
- **Raccourci Clavier Rapide** : Presser la touche `/` depuis n'importe où sur la page pour placer immédiatement le focus dans le champ de recherche.
- **Recherche & Filtrage** :
  1. Taper un mot-clé (ex: `internal`, `format`, `theme`, `date`).
  2. Le badge de compteur global indique le nombre total de correspondances trouvées (ex: `(3 résultats)`).
  3. Des pastilles numériques apparaissent sur les onglets natifs indiquant le nombre de correspondances dans chaque onglet (ex: `General (2)`, `Analytics (1)`).
  4. La page bascule automatiquement sur le premier onglet pertinent et entoure le champ ciblé d'un halo lumineux Redwood.
- **Effacement & Navigation** : Presser la touche `Échap` ou vider le champ pour réinitialiser la vue et retirer tous les halos visuels.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser un compte Sandbox ou Demo avec la page `/app/center/userprefs.nl`.
- **Scénario UAT-01 : Flux Nominal (Happy Path)** :
  1. Accéder à `/app/center/userprefs.nl` avec le module activé.
  2. Vérifier la présence de la barre de recherche Redwood sous le bandeau supérieur.
  3. Presser la touche `/` : le curseur se positionne dans l'input de recherche.
  4. Saisir `internal` :
     - Le badge affiche au moins `(1 résultat)`.
     - L'onglet `General` (ou équivalent) est sélectionné.
     - La case `SHOW INTERNAL IDS` est entourée d'un halo de surbrillance Redwood.
  5. Presser `Échap` : la recherche se vide, le halo disparaît, l'état initial des onglets est restauré.
- **Scénario UAT-02 : Cas Limites & Erreurs (Edge Cases)** :
  1. Saisir une chaîne inexistante (ex: `xyz999foobar`) :
     - Le compteur affiche `(0 résultat)`.
     - Aucun onglet n'est faussement activé, aucun crash en console.
  2. Basculer manuellement d'onglet pendant qu'une recherche est active : les halos persistent sur les champs de l'onglet cliqué s'ils correspondent à la requête.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Rafraîchir ou naviguer sur `/app/center/userprefs.nl` :
     - La barre de recherche n'est plus injectée.
     - Les raccourcis clavier `/` ne sont plus interceptés.
     - Aucun élément résiduel n'est présent dans le DOM natif.
- **Pass Criteria (Critères de succès)** :
  - Localisation instantanée de n'importe quelle préférence sans rechargement de page.
  - Bascule d'onglets fluide sans perturbation des événements natifs de NetSuite.
  - Zéro interférence avec le bouton native *Save* de NetSuite.
- **Fail Signals (Signaux d'échec)** :
  - Empêchement de la sauvegarde native des préférences.
  - Décalage de layout des onglets natifs ou disparition de champs.
  - Halos restant bloqués après effacement de la recherche.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par le concept ergonomique de filtrage rapide de préférences NetSuite popularisé par l'extension communautaire *SuitePreferences for NetSuite*.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome sous licence MIT/Apache, utilisant l'ancre `user-preferences-subtab` et le système d'isolation Shadow DOM / UI Kit Redwood de RaccoDeck. Zéro ligne de code tiers réutilisée.
