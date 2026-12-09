# Saved Search Filter Permalinks

Politique d'activation (2026-10-01) : désactivé par défaut, avec le risque `write` existant conservé. Les préférences explicites enregistrées ou importées restent inchangées. Le défaut ne remplace ni le consentement de nouvelle activation ni les contrôles propres à chaque opération.

Correction 0.4.163 — Les boutons de copie intégrés et du panneau n'annoncent un
succès que si le presse-papiers ou son repli confirme la copie. Un échec affiche
un statut accessible et permet une nouvelle tentative explicite ; le panneau
reste ouvert. La fermeture/désactivation supprime les ressources et empêche les
confirmations tardives ou un nouveau repli après l'échec d'une requête en attente.
Une copie déjà soumise au navigateur ne peut pas être annulée. Le champ temporaire
du repli est toujours retiré et le focus natif courant est restauré si possible.
Correction 0.4.164 — Chaque clic capture les filtres et le compteur courants ; cet
instantané reste stable pendant l'attente du presse-papiers. Les événements natifs
`input`, `change` et le reset non annulé du formulaire actualisent le compteur sans
remplacer les champs ou le bouton. Un ancien panneau ne peut pas adopter une autre
recherche après navigation, remplacement du document ou changement du frame.
Une affectation silencieuse à `.value` sans événement peut laisser le compteur
inchangé jusqu'au prochain événement/clic ; la copie relit toujours les valeurs.
La lecture utilise les constructeurs du document des filtres pour les frames.
La restauration native existante reste distincte et n'est pas qualifiée par cette
correction, notamment entre realms ; aucune preuve universelle JET/NetSuite réel
n'est déduite des tests synthétiques Classic/Next/frames.

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Sur l'écran des résultats d'une recherche sauvegardée (`/app/common/search/savedsearchresults.nl`), les utilisateurs ajustent les filtres interactifs (dates, statut, client, filiale). Cependant, l'URL du navigateur reste figée sur l'ID brut (`?searchid=123`). Pour partager cette vue filtrée précise avec un collègue ou la sauvegarder dans ses favoris, il est impossible d'envoyer un lien direct sans devoir expliquer oralement ou par écrit la liste des 5 filtres à cocher manuellement.
- **Solution RaccoDeck** : *Saved Search Filter Permalinks* ajoute un bouton d'action *Share Filtered View* dans la barre d'outils des résultats de recherche. Il capture l'état exact des filtres saisis, génère une URL pérenne sécurisée encodée et, lorsque ce lien est ouvert par un collaborateur, réapplique automatiquement les filtres dans le formulaire NetSuite.

## 2. Personas Cibles
- **Finance & Comptabilité** : Partage de listes de factures impayées filtrées par date d'échéance ou par filiale avec l'équipe de recouvrement.
- **Consultant Fonctionnel / ERP** : Partage d'états d'anomalies de paramétrage ou de listes de contrôle lors des phases de migration et de recette.
- **Power User / Opérations** : Sauvegarde de vues filtrées quotidiennes en favoris sans avoir à créer 10 variantes de recherches sauvegardées.
- **Administrateur NetSuite** : Diagnostic collaboratif d'erreurs de transactions avec les équipes métiers.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ Search Results | Spécifique aux écrans de résultats de recherches sauvegardées |
| **Interfaces NetSuite** | ✅ Redwood & Classic | S'ancre sur la barre d'outils de résultats `.uir-button-bar` |
| **Types d'enregistrements** | ✅ Toutes Recherches | Compatible avec toutes les recherches sauvegardées de transactions et d'entités |
| **Contexte de Frame** | Partiel | Lecture du document cible de l'adaptateur, y compris filtres HTML intégrés ; réapplication inter-realm non qualifiée |

## 4. Guide d'Utilisation
- **Activation & Emplacement** :
  - Activer dans *Options > Modules > Saved Searches & Exports*.
  - Ouvrir une recherche sauvegardée quelconque dans NetSuite : le bouton *Share Filtered View* (icône de partage SVG) apparaît dans la barre d'outils au-dessus des résultats.
- **Partage d'une Vue Filtrée** :
  1. Modifier un ou plusieurs critères dans la section supérieure de filtrage (ex: sélectionner la filiale `France` et le statut `Pending Approval`).
  2. Cliquer sur le bouton *Share Filtered View* :
     - Le module capture les filtres actifs et encode le payload sécurisé dans le hash de l'URL (`#rd_filter=...`).
     - L'URL complète est automatiquement copiée dans le presse-papiers avec notification de confirmation Redwood.
  3. Transmettre le lien généré à un collègue (via Slack, Teams, email).
- **Ouverture par le Destinataire** :
  - Lorsque le destinataire (ayant l'extension RaccoDeck active) clique sur le lien, NetSuite charge la recherche et RaccoDeck réinjecte automatiquement les valeurs de filtres dans les sélecteurs correspondants.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser une recherche de commandes ou de factures de démo en Sandbox.
- **Scénario UAT-01 : Génération et Réapplication d'un Permalien de Filtre (Happy Path)** :
  1. Ouvrir une recherche sauvegardée de commandes.
  2. Choisir un filtre de date (ex: `This Month`) et un statut précis.
  3. Cliquer sur le bouton *Share Filtered View* dans la barre d'outils : vérifier le toast de confirmation de copie.
  4. Ouvrir un nouvel onglet de navigateur et coller l'URL copiée.
  5. Vérifier que la page se charge et que les critères de filtre sont automatiquement pré-sélectionnés avec les valeurs enregistrées.
- **Scénario UAT-02 : Recherche sans filtres modifiés (Edge Cases)** :
  1. Cliquer sur le bouton alors qu'aucun filtre n'a été touché : le module génère une URL canonique propre vers la recherche sans payload de filtre inutile.
  2. Tester avec un filtre contenant des caractères accentués ou spéciaux : vérifier que l'encodage URL Base64URL préserve l'intégrité de la chaîne.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options.
  2. Revenir sur la page des résultats :
     - Le bouton de partage est immédiatement retiré de la barre d'outils.
     - L'ouverture d'un lien avec `#rd_filter=` ne déclenche aucune réapplication automatique.
- **Pass Criteria (Critères de succès)** :
  - Réapplication exacte des valeurs sélectionnées sans altérer les critères de base de la recherche sauvegardée.
  - Zéro rechargement en boucle infinie de la page.
  - Copie instantanée dans le presse-papiers.
- **Fail Signals (Signaux d'échec)** :
  - Écrasement définitif de la définition de la recherche sauvegardée (ce module ne doit JAMAIS sauvegarder la recherche dans la base NetSuite).
  - Décalage des boutons d'export natifs NetSuite (CSV, Excel, PDF).
  - Erreurs de décodage JSON en console.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Conçu et implémenté en clean-room lors de la Vague 3 RaccoDeck pour répondre aux besoins d'alignement collaboratif exprimés par la communauté NetSuite.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome utilisant l'ancre `search.results`, le composant React `ShareFilterButton` sous Shadow DOM et un encodage d'état sécurisé. Zéro code externe.
