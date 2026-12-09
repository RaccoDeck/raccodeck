# Smart Record Permalink Copy

Politique d'activation (2026-10-01) : désactivé par défaut. Les choix explicites enregistrés ou importés sont conservés ; le paquet collègue all-off reste une politique distincte. Aucun comportement de copie ou qualification navigateur n'est modifié par ce défaut.

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans NetSuite, les URLs de la barre d'adresse contiennent systématiquement des paramètres superflus ou instables (`&whence=`, `&cf=`, `&selectedtab=`, `&e=T`). Lors du partage d'un enregistrement dans Slack, Microsoft Teams, Jira ou par email, les utilisateurs doivent manuellement copier l'URL, effacer les paramètres parasites, puis chercher le nom du client et le numéro de commande pour formater un lien intelligible (ex: `[Commande SO1042 - ACME Corp](https://...)`), ce qui est fastidieux.
- **Solution RaccoDeck** : *Smart Record Permalink Copy* injecte un bouton d'action compact Redwood dans l'en-tête de l'enregistrement. En un seul clic, il propose un menu déroulant permettant de copier instantanément l'enregistrement sous 3 formats prêts à l'emploi : Lien Markdown formaté avec nom et référence, Lien HTML enrichi pour collage direct dans Teams/Outlook, ou URL canonique HTTPS épurée de tout paramètre inutile.

## 2. Personas Cibles
- **Power User / Opérations** : Partage instantané de commandes, expéditions et fiches clients dans les canaux de discussion d'équipe (Slack, Teams).
- **Consultant Fonctionnel / ERP** : Rédaction rapide de tickets d'assistance ou de documentation de recette avec liens cliquables formatés.
- **Support & Diagnostic Helpdesk** : Transmission rapide de permaliens fiables et pérennes aux équipes techniques.
- **Finance & Comptabilité** : Échange rapide de pièces comptables (factures, avoirs, règlements) entre collaborateurs.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ View & Edit | Fonctionne sur les enregistrements en consultation et en saisie |
| **Interfaces NetSuite** | ✅ Redwood & Classic | S'ancre sur `record.actions.primary` avec fallback sur `record.breadcrumb` |
| **Types d'enregistrements** | ✅ Transactions & Entités | Compatible commandes, factures, devis, clients, fournisseurs |
| **Contexte de Frame** | ✅ Top Frame \| ❌ Iframes | Actif sur la fenêtre principale de l'enregistrement |

## 4. Guide d'Utilisation
- **Activation & Emplacement** :
  - Activer dans *Options > Modules > Quality of Life / Navigation*.
  - Ouvrir une fiche de transaction ou d'entité NetSuite : un bouton Redwood discret avec l'icône de lien SVG apparaît dans la barre d'actions de l'enregistrement.
- **Options de Copie en 1 Clic** :
  1. Cliquer sur le bouton *Smart Permalink* : un menu contextuel Shadow DOM s'ouvre.
  2. Choisir le format souhaité :
     - 📋 **Lien Markdown** : Copie `[TypeEnregistrement #Numéro - Entité](URL_Canonique)` (ex: `[Sales Order #SO1042 - ACME Corp](https://system.netsuite.com/app/accounting/transactions/salesord.nl?id=123)`).
     - 🌐 **Lien Enrichi (HTML / Rich Text)** : Copie un hypertexte cliquable stylé, idéal pour coller directement dans Outlook, Word, Microsoft Teams ou Google Docs.
     - 🔗 **URL Épurée** : Copie uniquement l'URL HTTPS canonique nettoyée de tous les paramètres `&whence=`, `&e=`, etc.
  3. Une icône de validation Redwood SVG et un toast discret confirment la copie immédiate dans le presse-papiers.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser une commande client de démo (`SO-TEST-001`) associée au client `ACME Corp` en Sandbox.
- **Scénario UAT-01 : Copie de Lien Markdown sur Commande (Happy Path)** :
  1. Ouvrir la commande de démo `SO-TEST-001`.
  2. Vérifier la présence du bouton *Smart Permalink* dans l'en-tête d'actions.
  3. Cliquer sur le bouton : le menu s'ouvre sans dépasser de l'écran.
  4. Sélectionner *Copier en Markdown* :
     - Vérifier l'apparition du toast de confirmation.
     - Coller dans un éditeur : vérifier le format `[Sales Order #SO-TEST-001 - ACME Corp](https://...id=...)`.
     - Vérifier l'absence absolue de paramètres de session ou `whence` dans l'URL.
- **Scénario UAT-02 : Enregistrement sans entité associée (Edge Cases)** :
  1. Ouvrir un enregistrement sans tiers (ex: écriture de journal ou inventaire) :
     - Vérifier que le titre est formaté proprement `[Journal Entry #JE-100](https://...)` sans mention `null` ou `undefined`.
  2. Cliquer en dehors du menu déroulant : vérifier sa fermeture automatique immédiate.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Revenir sur la page NetSuite sans recharger :
     - Le bouton de permalien et son conteneur ShadowRoot sont immédiatement retirés de l'en-tête natif.
     - Aucun résidu de z-index ni écouteur d'événement orphelin ne subsiste.
- **Pass Criteria (Critères de succès)** :
  - Extraction exacte du numéro de document et de l'entité.
  - Nettoyage rigoureux de l'URL sans casser les paramètres indispensables (`id=`).
  - Aucun style n'échappe du ShadowRoot pour modifier la charte NetSuite native.
- **Fail Signals (Signaux d'échec)** :
  - Génération d'une URL relative ou incomplète.
  - Menu déroulant passant derrière les tableaux natifs ou bloqué par un z-index insuffisant.
  - Décalage des boutons d'actions natifs (*Edit*, *Back*, *Print*).

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Conçu et développé en clean-room dans le cadre de la Vague 3 RaccoDeck, en réponse aux besoins récurrents de partage documenté exprimés sur Reddit `r/Netsuite` et *NetSuite Professionals*.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome s'appuyant sur l'ancre `record.actions.primary`, l'adaptateur de contexte de page et les composants React sous Shadow DOM de RaccoDeck. Zéro dépendance tierce.
