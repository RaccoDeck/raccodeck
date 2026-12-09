# Record Visual Tagger

## Intention et Problème Résolu
Lorsqu'un utilisateur consulte un enregistrement dans NetSuite (devis, commande, facture, fiche client), le statut de la transaction ou la criticité du client est souvent noyé au milieu de dizaines de champs d'en-tête ou relégué dans un sous-onglet secondaire. L'absence de repère visuel immédiat peut entraîner des erreurs d'aiguillage, comme le traitement d'une commande d'un client stratégique (VIP) comme une commande ordinaire, ou la tentative de modification d'une transaction déjà clôturée ou sous blocage crédit.

Le module **Record Visual Tagger** apporte une solution visuelle non destructive en injectant des repères compacts et colorés (badges Redwood) directement à côté du titre principal de l'enregistrement. En lecture seule stricte, il analyse les structures d'en-tête natives reconnues pour afficher instantanément le statut normalisé (Validé, En attente, Rejeté/Bloqué) ou les classifications clés (Client VIP / Strategic Account), sans jamais modifier le titre natif, les valeurs du formulaire ni soumettre de requêtes.

---

## Personas Cibles
- **Développeur SuiteScript (`developer`)** : Contrôle que l'injection du tagger ne perturbe pas les scripts de formulaire Client Scripts (`pageInit`, `fieldChanged`) ni les sélecteurs DOM natifs.
- **Administrateur NetSuite (`admin`)** : Améliore le confort visuel des utilisateurs métiers tout en s'assurant de la conformité avec les processus de validation de l'entreprise.
- **Consultant NetSuite (`consultant`)** : Configure une expérience utilisateur intuitive lors des démonstrations et des déploiements sans surcharger les formulaires de champs calculés superflus.
- **Équipe Comptable & Finance (`finance`)** : Identifie d'un coup d'œil les transactions en statut `Credit Hold`, `Overdue` ou `Paid In Full` pour sécuriser les relances et encaissements.
- **Power User & Opérations (`power-user`)** : Priorise le traitement des commandes de clients grands comptes (`VIP Customer`) dès l'ouverture de la fiche.
- **Support Technique (`support`)** : Diagnostique rapidement le statut effectif d'un dossier sans devoir chercher dans l'historique des modifications système.

---

## Guide d'Utilisation et Workflows

### 1. Repères Visuels Prédéfinis (Built-in Highlights)
Le module analyse en lecture seule les éléments natifs de l'en-tête et applique automatiquement des badges stylisés selon des règles strictes et insensibles à la casse :

| Source Native | Valeurs Reconnues | Rendu Visuel Redwood |
| :--- | :--- | :--- |
| **Statut Transaction** | `Approved`, `Billed`, `Closed`, `Paid In Full` | Badge de succès (vert Redwood) avec icône `check` |
| **Statut Transaction** | `Pending Approval`, `Pending Billing`, `Pending Fulfillment`, `Partially Fulfilled` | Badge d'avertissement (orange Redwood) avec icône `clock` ou `info` |
| **Statut Transaction** | `Hold`, `Rejected`, `Cancelled`, `Canceled`, `Credit Hold`, `Overdue` | Badge de danger (rouge Redwood) avec icône `warning` |
| **Nom de l'Entité** | Mot entier `VIP`, `Enterprise`, `Key Account`, ou `Strategic` | Badge distinction `VIP Customer` (EN) ou `Client VIP` (FR) avec icône `star` |

### 2. Emplacement et Isolation Shadow DOM
- L'ancrage s'effectue sur le titre sémantique de l'enregistrement (`record.title`).
- Le composant est rendu au sein d'un **Shadow DOM ouvert** avec bail d'occupation unique (`placement lease`).
- Le composant est annoncé poliment aux lecteurs d'écran comme une zone de statut atomique (`aria-live="polite"`).

### 3. Réglages et Internationalisation
- Option principale : `enableBuiltinRules` (Afficher les repères prédéfinis), active par défaut.
- Prise en charge bilingue complète (Français et Anglais) pour les libellés RaccoDeck, tout en conservant le texte natif d'origine pour éviter toute ambiguïté.

---

## Protocole de Recette UAT (Multi-Style Checklists for Dummies)

### [Classic] — NetSuite Classic UI
- [ ] Ouvrir une commande client avec statut `Pending Approval` : constater la présence du badge d'avertissement orangé à côté du titre.
- [ ] Ouvrir une facture en statut `Paid In Full` : vérifier le badge vert de succès.
- [ ] Ouvrir un client comportant la mention `VIP` dans son nom : vérifier le badge distinctif violet/or `Client VIP`.
- [ ] Vérifier que le titre natif et le numéro d'enregistrement restent entièrement sélectionnables et copiables à la souris.

### [Redwood] — Oracle Redwood Experience
- [ ] Accéder à un enregistrement sous le thème Oracle Redwood.
- [ ] Constater l'alignement harmonieux des badges avec la typographie Redwood et les marges de l'en-tête.
- [ ] Vérifier que les contrastes de couleurs respectent les standards WCAG AA en thème clair comme en thème sombre.

### [Next] — Next Experience & Iframe Wrapper
- [ ] Ouvrir un enregistrement sous l'environnement Next Experience.
- [ ] Confirmer que le tagger s'ancre sur le titre visible de l'hôte tout en extrayant les informations de statut depuis l'iframe Classic sous-jacente.
- [ ] Effectuer une navigation SPA vers un autre enregistrement : vérifier que les badges se mettent à jour immédiatement sans doublon.

### [Command Center] — Intégration Palette & RaccoDeck
- [ ] Ouvrir la Command Palette RaccoDeck : rechercher « Record Visual Tagger ».
- [ ] Désactiver l'option « Afficher les repères prédéfinis » dans les réglages : vérifier la disparition immédiate des badges sans rechargement.
- [ ] Réactiver l'option : les badges réapparaissent instantanément à leur emplacement précis.

### [Common] — Sécurité, Robustesse & Zéro Risque
- [ ] Zéro écriture : s'assurer qu'aucun champ n'est modifié en base et qu'aucun événement de modification (`dirty form`) n'est émis.
- [ ] 100% SVG vectoriel : aucune icône emoji ou caractère brut (utilisation exclusive du catalogue central `createSvgIcon`).
- [ ] Z-index < 99 : aucun risque de superposition indésirable sur les alertes ou menus système.

---

## Nettoyage et Zéro-Leakage (Zero-Leakage & Teardown Protocol)
Le module assure un nettoyage complet dès sa désactivation ou lors d'une transition de page :
- **Désactivation (`onDisable`)** :
  - Désinscription immédiate du bus de mutations (`mutation bus`).
  - Suppression des écouteurs d'événements `input`, `change`, de langue et de chargement.
  - Libération du bail de placement (`placement lease`).
  - Destruction du conteneur hôte Shadow DOM et retrait du slot partagé.
  - Annulation de toute tâche asynchrone de rafraîchissement programmée.
- **Remplacement de document** :
  - Les références aux éléments du DOM précédent sont immédiatement purgées, garantissant l'absence de fuite mémoire sur les applications monopages (SPA).

---

## Maintenance et Provenance
- **Mainteneur principal** : the project owner.
- **Inspiration déclarée** : *NetSuite Utilities* (Matt Bernstein), profil vérifié dans le registre des sources.
- **Licence** : MIT — RaccoDeck Extension Lab.
