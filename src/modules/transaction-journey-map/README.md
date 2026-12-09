# Transaction Journey Map

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans NetSuite, retracer le cycle de vie complet d'une transaction commerciale (*Order-to-Cash* ou *Procure-to-Pay*) nécessite de naviguer laborieusement entre plusieurs sous-onglets ("Related Records", "Fulfillments", "Billing", "History") ou d'exécuter des recherches sauvegardées annexes. Sur les comptes d'entreprise où les transactions portent des dizaines de scripts utilisateur et de flux de travail complexes, l'injection de composants lourds ralentit fortement le chargement de la page et crée des conflits de performance.
- **Solution RaccoDeck** : *Transaction Journey Map* affiche une frise chronologique intuitive du cycle de vie de la transaction (de l'opportunité au paiement client, ou de la demande d'achat au paiement fournisseur). Pour garantir une empreinte nulle au chargement initial de l'enregistrement, le module démarre par défaut en mode replié (*collapsed by default*) sous la forme d'un ruban compact Oracle Redwood. Le scan approfondi des liens et l'interrogation de l'enregistrement ne s'exécutent qu'à la demande explicite de l'utilisateur (*lazy loading on expand*), évitant tout ralentissement ou conflit avec les scripts métier NetSuite.
- **Architecture & Performance** :
  - **Empreinte initiale zéro (Zero-Footprint Idle)** : Au chargement de la transaction, seul un ruban discret (~28px de hauteur) est inséré dans l'en-tête. Aucun scan lourd de 2 000 ancres ni appel SuiteScript asynchrone n'est déclenché tant que le ruban n'est pas déployé.
  - **Chargement différé (Lazy Loading)** : Le clic sur le ruban ou son bouton déclenche le chargement asynchrone sécurisé des étapes avec un indicateur de chargement SVG Redwood (`spinner`).
  - **Design Oracle Redwood & Accessibilité** : Utilisation d'icônes SVG vectorielles (`route`, `chevron-right`, `chevron-down`, `refresh`, `search`, `copy`, `clipboard`, `list-tree`, `trash`, `close`) et attributs ARIA (`aria-expanded`, `aria-busy`, `role="status"`). La qualification réelle des profils Classic, Redwood et Next reste distincte des tests locaux.

## 2. Personas Cibles
- **Consultant fonctionnel & Administrateur** : Visualisation instantanée de l'avancement d'un flux Order-to-Cash ou Procure-to-Pay sans quitter la fiche transaction.
- **Équipe Comptabilité & Finance** : Rapprochement rapide entre commandes, factures, encaissements et avoirs pour le contrôle des règlements et écritures.
- **Opérations & Logistique (Power User)** : Contrôle des expéditions d'articles (*Item Fulfillments*) et réceptions fournisseurs (*Item Receipts*) liées aux commandes.
- **Support & Développeur SuiteScript** : Diagnostic rapide de l'arborescence des transactions associées et inspection des identifiants internes via le panneau de détails.

## 3. Matrice de Compatibilité & Styles UI
| Environnement / Style | Statut | Comportement & Rendu |
| :--- | :---: | :--- |
| **Classic NetSuite** | Qualification partielle | Ruban et frise prévus après le titre `#div__title`. La recette complète du module reste ouverte. |
| **Oracle Redwood** | À qualifier | Styles prévus ; compatibilité et contraste à vérifier sur un profil réel. |
| **Next / SuiteExperience** | À qualifier | Intégration et alignement à vérifier sur un profil réel. |
| **Command Center** | À qualifier | La fermeture locale du panneau Details ne qualifie pas les autres surfaces du module. |

## 4. Guide d'Utilisation
- **Activation & Configuration** :
  - Se rendre dans *Options > Modules > Record Editing > Transaction Journey Map*.
  - Configurer les paramètres selon les besoins :
    - `Démarrer replié (chargement différé)` : Activé par défaut pour préserver la vitesse de chargement native.
    - `Activer le cycle Order-to-Cash (O2C)` et `Activer le cycle Procure-to-Pay (P2P)`.
    - Sélecteurs par étape : activer ou masquer les opportunités, devis, commandes, expéditions, factures, paiements ou avoirs.
    - `Autoriser la suppression d'arborescence` : Désactivé par défaut (action destructive haute sécurité).
- **Navigation & Utilisation au quotidien** :
  1. Ouvrir une commande client ou un bon de commande accessible avec le rôle courant, en mode consultation.
  2. Le ruban compact apparaît en haut du formulaire avec l'icône SVG `route`, le nom du cycle (`Order-to-Cash` ou `Procure-to-Pay`) et le numéro de document.
  3. Cliquer sur le ruban ou sur le bouton **Expand** : le module charge les liens associés et déploie la frise des étapes (*Quote ➔ Sales Order ➔ Fulfillment ➔ Invoice ➔ Payment*).
  4. Les étapes sont colorées selon leur état :
     - **Bleu foncé (`Current`)** : Transaction actuellement consultée.
     - **Vert (`Observed`)** : Transactions parentes ou enfants détectées avec le nombre de liens trouvés.
     - **Gris neutre (`Expected missing`)** : Étapes non encore atteintes ou absentes du flux.
     - **Pointillés gris (`Not applicable`)** : Étapes ignorées ou non applicables (ex: flux vente comptant comprimé).
  5. **Actions de la barre d'outils** :
     - **Refresh visible evidence** : Réanalyse les liens visibles dans le DOM sans recharger la page.
     - **Read related txns** : Interroge la base via SuiteQL / page bridge pour découvrir les liens `Created From` profonds.
     - **Copy JSON** / **Copy Markdown** : Copie le rapport complet dans le presse-papier pour documenter un ticket ou dossier client.
     - **Details** : Ouvre un panneau flottant listant l'ensemble des preuves, URL, types d'enregistrements et statuts.
       Le bouton **Close** reçoit le focus à l'ouverture depuis **Details**. **Close** ou Échap ferme le panneau ; Échap respecte la priorité des autres overlays et modales. Le focus revient au bouton d'origine seulement s'il est encore connecté au document courant et que le panneau possède encore le focus. Le statut précédent du ruban est restauré seulement si aucune action plus récente ne l'a remplacé. Replier ou reconstruire le ruban retire également le panneau et son écouteur clavier.
     - **Collapse** : Replie instantanément la frise dans son ruban compact.

## 5. Périmètre Sécuritaire & Suppression d'Arborescence (Destructive Action Boundary)
- **Règle de sécurité stricte** : Par défaut, *Transaction Journey Map* est un outil 100% en lecture seule (*read-only*). Il n'exécute aucune écriture, modification ou suppression automatique.
- **Suppression d'arborescence (`allowTreeDeletion`)** :
  - Cette fonctionnalité avancée est destinée exclusivement aux environnements Sandbox et aux administrateurs pour nettoyer des chaînes de test.
  - Elle exige l'activation explicite du paramètre dans les options.
  - Lorsqu'elle est activée, des cases à cocher apparaissent dans le panneau de détails (la transaction courante n'est jamais sélectionnable).
  - L'opération exige une confirmation explicite (`window.confirm`).
  - L'effacement s'exécute dans l'ordre topologique inverse strict (les transactions enfants les plus en aval, telles que paiements et factures, sont supprimées avant les commandes parentes) via `runRecordWriteOperation`.

## 6. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Données de test** : Utiliser un compte Sandbox avec un cycle de vente complet (Devis EST-101 ➔ Commande SO-202 ➔ Expédition IF-303 ➔ Facture INV-404 ➔ Paiement CUSTPYMT-505).

- **Scénario UAT-01 : Checklist "For Dummies" par Style UI (Chargement replié & déploiement)** :
  - `[Common]` Ouvrir la commande client de test en mode consultation (`/app/accounting/transactions/salesord.nl?id=...`).
  - `[Common]` Vérifier l'état initial : seul le ruban compact (~28px) est affiché, avec l'icône SVG `route`, le badge `Order-to-Cash`, l'identifiant de la commande et le bouton **Expand**. La frise détaillée n'est pas chargée (empreinte DOM minimale).
  - `[Classic]` Sur le thème Classic de NetSuite, vérifier que le ruban s'intègre immédiatement sous le titre standard sans masquer les boutons natifs ("Edit", "Back", etc.).
  - `[Redwood]` Sur le thème Oracle Redwood, vérifier que le ruban adopte les coins arrondis 8px, la bordure Redwood discrète `#d1d5db` et l'espacement harmonieux.
  - `[Next]` Dans l'environnement Next/SuiteExperience, vérifier l'alignement fluide du ruban avec la grille moderne.
  - `[Common]` Cliquer sur **Expand** : observer l'icône de chargement SVG `spinner`, puis le déploiement fluide de la frise chronologique avec toutes les étapes du cycle.
  - `[Common]` Cliquer sur **Collapse** : la frise se replie immédiatement dans le ruban compact sans perte d'information.
  - `[Common]` Cliquer à nouveau sur **Expand** : la frise réapparaît instantanément sans recharger les données du serveur.

- **Scénario UAT-02 : Actions de la barre d'outils & Panneau de détails** :
  - `[Common]` Depuis la frise déployée, vérifier la présence des 6 boutons avec leurs icônes SVG Redwood respectives (`refresh`, `search`, `copy`, `clipboard`, `list-tree`, `chevron-down`).
  - `[Common]` Cliquer sur **Copy Markdown** : coller dans un éditeur et vérifier la structure du tableau Markdown avec les étapes et liens.
  - `[Common]` Cliquer sur **Details** : vérifier l'ouverture de l'overlay avec le tableau récapitulatif complet et le bouton de fermeture `Close`.
  - `[Common]` Fermer le panneau de détails via la touche Échap ou le bouton Close.
  - `[Common]` Vérifier le focus sur **Close**, puis le retour vers **Details** et la restauration du statut du ruban. Répéter après réouverture et vérifier qu'une modale ou un overlay prioritaire possède son propre Échap sans fermer Details simultanément. Ces scénarios restent à qualifier sur l'extension installée et dans NetSuite ; les tests locaux du correctif ne valident ni la lecture enrichie, ni la copie, ni la suppression.

- **Scénario UAT-03 : Cycle de vie & Nettoyage (Zero-Leakage & Cleanup)** :
  - `[Common]` Naviguer vers un enregistrement non transactionnel (ex: `/app/common/entity/custjob.nl`) : vérifier que le composant `#nsp-transaction-journey-map` et ses styles `#nsp-transaction-journey-map-style` sont intégralement supprimés du DOM.
  - `[Common]` Désactiver le module dans les options : vérifier la disparition immédiate sans laisser d'écouteurs d'événements ni de nœuds orphelins.

- **Critères de succès (Pass Criteria)** :
  - Ruban replié par défaut à empreinte nulle sur chaque fiche transaction.
  - Zéro emoji ou caractère texte basique utilisé en guise d'icône : 100% icônes SVG Redwood conformes.
  - Chargement asynchrone différé au premier déploiement sans blocage de l'interface utilisateur.
  - Nettoyage DOM rigoureux à la navigation et lors de la désactivation.

## 7. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par les travaux communautaires sur la visualisation des flux de transactions NetSuite (*NetSuite Transaction Tree* par Waleed Bin Khalid, *NetSuite Related Records Pro*, *NetSuite Utils* par George Harrington, *SuitePreferences* par Caleb Moore, et *SuiteAdvanced* par Adam Smith / burkybang).
- **Implémentation Clean-Room RaccoDeck** : Réécriture intégrale en TypeScript sous licence MIT, intégrant le cycle de vie asynchrone non intrusif, la conformité d'accès aux données NetSuite, et les standards d'architecture Oracle Redwood.
