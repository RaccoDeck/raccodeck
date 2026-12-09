# Quick Cash Application Helper

Politique d'activation (2026-10-01) : risque `write`, désactivé par défaut. L'aide peut modifier les contrôles natifs de paiement ; l'absence de sauvegarde automatique ne rend pas ces actions en lecture seule. Les préférences explicites enregistrées ou importées sont conservées. Cette classification ne constitue pas une qualification comptable ou live.

## Restauration des lignes

Le filtre conserve le `display` inline et sa priorité pour chaque ligne exacte, une seule fois pendant qu'elle est masquée. Show All, Escape, désactivation et changement de document restaurent ces valeurs uniquement si elles correspondent encore à la dernière écriture du module. Une mise à jour native ultérieure reste intacte ; une ligne retirée ne transfère pas sa baseline à une autre ligne. Les abonnements et le nettoyage sont liés au document d'origine, y compris dans une iframe. Le cleanup d'une ancienne portée ne retire pas le toolbar d'un remontage plus récent. Les fixtures de coexistence ne qualifient pas un compte NetSuite live.

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Sur le formulaire d'encaissement client (*Customer Payment* sur `/app/accounting/transactions/custpymt.nl`), faire correspondre un paiement reçu avec une facture parmi des dizaines ou centaines de factures impayées (*Invoices*) est une tâche fastidieuse. L'utilisateur doit souvent faire défiler un tableau immense, chercher manuellement le numéro de commande ou le montant exact, et cocher la case d'application correspondante unitairement.
- **Solution RaccoDeck** : *Quick Cash Application Helper* injecte une barre d'outils d'assistance rapide au-dessus de la sous-liste des factures à appliquer. Elle propose un filtre instantané au clavier (par n° de facture, n° de bon de commande ou date d'échéance), un bouton **Match Exact Amount** pour localiser et cocher en 1 clic la facture correspondant exactement au montant du paiement reçu, et un bouton **Show All** pour rétablir la liste complète sans recharger la page.
- **Architecture & Performance** :
  - **Barre d'outils Shadow DOM isolée** : Encapsulée dans une surface Shadow DOM étanche avec z-index plafonné sous 99, évitant tout conflit CSS ou de sélecteur avec NetSuite.
  - **Standardisation 100% SVG Oracle Redwood** : Utilisation exclusive de l'icône vectorielle SVG Redwood native `bolt` (zéro emoji Unicode), boutons épurés, badge de statut dynamique avec retour visuel immédiat.
  - **Délégation native sécurisée** : Lors de la correspondance exacte, le module coche la case native `apply` et délègue le calcul des totaux à la logique événementielle native de NetSuite sans jamais forcer de soumission de paiement intempestive.

## 2. Personas Cibles
- **Comptabilité Clients & Trésorerie (Finance)** : Traitement accéléré des relevés bancaires quotidiens et des encaissements clients sans scroller des centaines de lignes.
- **Administrateur NetSuite** : Réduction du temps de saisie pour les équipes comptables et amélioration de la fiabilité des lettrages.
- **Consultant ERP** : Démonstration et mise en œuvre d'un flux de lettrage client ergonomique et sans friction.
- **Power User & Opérations** : Recherche instantanée par numéro de PO ou de bon de livraison client dans la liste des factures impayées.
- **Support & Assistance** : Diagnostic rapide des règlements clients complexes comportant des montants partagés.

## 3. Matrice de Compatibilité & Styles UI
| Environnement / Style | Statut | Comportement & Rendu |
| :--- | :---: | :--- |
| **Classic NetSuite** | ✅ Conforme | Barre d'outils positionnée au-dessus de la sous-liste `#apply_pane`, typographie système et contraste lisible. |
| **Oracle Redwood** | ✅ Conforme | Design épuré, bouton primaire bleu Redwood, icône vectorielle SVG `bolt`, champ de filtre avec bordure subtile. |
| **Next / SuiteExperience** | ✅ Conforme | Détection fluide du conteneur d'encaissement et adaptation à la grille moderne. |
| **Command Center** | ✅ Compatible | Intégration et paramétrage direct via les options globales de RaccoDeck. |

## 4. Guide d'Utilisation
- **Activation & Configuration** :
  - Se rendre dans *Options > Modules > Transactions > Quick Cash Application Helper*.
  - Activer le module.
- **Workflow d'utilisation au quotidien** :
  1. Ouvrir la page de saisie d'un encaissement client (*Transactions > Customers > Accept Customer Payments*).
  2. Sélectionner le client et renseigner le montant du paiement reçu dans le champ d'en-tête (ex: `1 250.00 €`).
  3. Dans la barre d'outils RaccoDeck située au-dessus de la sous-liste des factures :
     - **Filtrage rapide** : Taper quelques caractères dans le champ de recherche (ex: `9921` ou `INV-1002`). La liste ne garde instantanément que les factures correspondantes. Appuyer sur **Échap** pour réafficher toutes les factures.
     - **Correspondance exacte en 1 clic** : Cliquer sur **Match Exact Amount**. Le module compare le montant du paiement avec le montant dû de chaque ligne et coche automatiquement la facture correspondante en la faisant défiler au centre de l'écran.
  4. Vérifier les montants lettrés, puis cliquer sur le bouton natif NetSuite **Save** pour enregistrer la transaction.

## 5. Architecture, Sécurité & Nettoyage (Zero-Leakage)
- **Sécurité transactionnelle** :
  - Le module ne valide ni n'enregistre jamais la transaction de manière autonome. La décision finale d'enregistrement (*Save*) appartient toujours à l'utilisateur humain.
  - Les contrôles désactivés ou les montants négatifs invalides sont protégés contre toute sélection erronée.
- **Garantie Zero-Leakage (Nettoyage)** :
  - À la désactivation ou lors de la navigation, l'écouteur du bus d'observation est désabonné et l'élément Shadow DOM est supprimé.
  - La visibilité native de toutes les lignes de facture du tableau est restaurée sans persistance résiduelle.

## 6. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Prérequis** : Disposer d'un compte Sandbox avec un client ayant au moins deux factures impayées (ex: 500 € et 1 250 €).

- **Scénario UAT-01 : Checklist "For Dummies" par Style UI (Recherche & Match Exact)** :
  - `[Common]` Ouvrir la page d'encaissement client (`/app/accounting/transactions/custpymt.nl`).
  - `[Common]` Vérifier l'apparition de la barre d'outils avec l'icône SVG `bolt` et le titre *Cash Application Assistant*.
  - `[Classic]` Sur le thème Classic, vérifier que la barre s'intègre harmonieusement au-dessus de la sous-liste sans chevaucher les onglets natifs.
  - `[Redwood]` Sur le thème Redwood, vérifier le style moderne (icône SVG Redwood, coins arrondis 6px, bouton bleu Redwood).
  - `[Next]` Dans l'environnement Next, vérifier le dimensionnement fluide de la barre.
  - `[Common]` Taper un identifiant partiel dans le champ de recherche : vérifier que seules les lignes correspondantes restent affichées et que le feedback indique le nombre de lignes visibles.
  - `[Common]` Appuyer sur la touche **Échap** dans le champ de recherche : vérifier que toutes les lignes réapparaissent et que le champ se vide.
  - `[Common]` Indiquer le montant `1250` dans le paiement d'en-tête et cliquer sur **Match Exact Amount** : vérifier que la ligne correspondante est cochée et que NetSuite met à jour le montant appliqué.

- **Scénario UAT-02 : Désactivation propre** :
  - `[Common]` Désactiver le module dans les options : vérifier que la barre disparaît immédiatement et que toutes les lignes de la sous-liste sont visibles dans leur état d'origine.

## 7. Provenance, Inspirations & Crédits
- Module développé par les contributeurs de RaccoDeck.
- Inspiré de l'outil *ApplyFast - NetSuite Cash Application Assistant* et des besoins exprimés par les gestionnaires de recouvrement et trésoriers NetSuite.
- Standardisation vectorielle SVG 100% conforme à Oracle Redwood.
