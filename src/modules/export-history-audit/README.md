# Export History Audit

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Dans le cadre de la conformité RGPD / SOX et de la gouvernance des données d'entreprise, les administrateurs et responsables de sécurité doivent savoir quels exports de données (recherches sauvegardées, classeurs SuiteAnalytics, listes d'enregistrements) ont été réalisés localement par les extensions du navigateur. Auparavant, les modules de test présentaient des données fictives ("Open Invoices", etc.) comme si elles étaient réelles et ne validaient pas l'intégrité du stockage.
- **Solution RaccoDeck** : *Export History Audit* fournit un journal d'audit local, honnête et transparent des exports réalisés via l'extension. Il garantit qu'aucun faux événement n'est inventé (état vide par défaut respecté), valide la forme stricte de chaque entrée, neutralise les risques d'injection de formules dans les fichiers CSV générés et n'envoie aucune donnée vers des serveurs externes (100% stockage local chiffré dans le profil du navigateur).
- **Architecture & Isolation** : Le module est totalement isolé dans le Command Center (`Command Center Isolated`), ce qui le rend indépendant du style d'interface natif (Classic, Redwood ou Next) de la page sous-jacente. Il utilise exclusivement des icônes SVG Redwood conformes aux standards visuels du projet.

## 2. Personas Cibles
- **Délégué à la Protection des Données (DPO) & Sécurité** : Audit local des volumes de lignes et types de données exportés depuis NetSuite.
- **Administrateur NetSuite** : Vérification des opérations d'extraction locales pour prévenir les fuites de données.
- **Contrôleur Interne / Auditeur SOX** : Consultation des dates, heures et sources précises des fichiers téléchargés.
- **Utilisateur & Consultant** : Historique personnel des extractions pour retrouver rapidement un export récent.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Périmètre d'action** | ✅ Local & Privé | Aucune télémétrie ni requête réseau sortante |
| **Interfaces NetSuite** | ✅ Classic, Redwood & Next | Fonctionne de manière identique sur tous les thèmes NetSuite |
| **Command Center** | ✅ Totalement isolé | Rendu dans un ShadowRoot dédié ; ne modifie aucun champ natif |
| **Protection Tableur** | ✅ Neutralisation active | Caviardage des préfixes hostiles (`=`, `+`, `-`, `@`, tabulations) |

## 4. Guide d'Utilisation
- **Activation** : Activer *Export History Audit* dans *Options > Modules > Saved Searches & Exports*.
- **Accès depuis NetSuite** :
  1. Ouvrir le Command Center (`Ctrl+Maj+P` ou icône d'extension).
  2. Sélectionner **Export History & Privacy Audit**.
- **Fonctionnalités du panneau** :
  - **Métriques d'en-tête** : Nombre total d'exports enregistrés, volume cumulé de lignes exportées, et confirmation du stockage local privé.
  - **Recherche & Filtrage** : Champ de recherche en temps réel par titre de rapport ou format (`CSV`, `XLSX`, `JSON`).
  - **Export du Journal d'Audit** : Bouton **Export Audit CSV** générant un journal d'audit sécurisé horodaté.
  - **Effacement Sécurisé** : Bouton **Clear** avec confirmation explicite pour vider l'historique local.

## 5. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Données de test anonymisées** : Effectuer des exports de test sur une recherche de démo en Sandbox.
- **Scénario UAT-01 : Checklist "For Dummies" par Style UI** :
  - `[Common]` Ouvrir NetSuite et lancer le Command Center (`Ctrl+Maj+P`).
  - `[Common]` Ouvrir le panneau "Export History & Privacy Audit".
  - `[Common]` Vérifier l'état initial : sur une installation neuve ou après effacement, la table affiche honnêtement "No exports recorded yet" (aucun faux exemple affiché).
  - `[Classic]` Sur l'interface Classic, vérifier que le panneau s'affiche centré et lisible, avec les icônes SVG Redwood `shield`, `download` et `trash`.
  - `[Redwood]` Sur l'interface Redwood d'Oracle, vérifier que le contraste du panneau respecte la palette sombre/claire Redwood sans interférence avec le header système.
  - `[Next]` Dans le contexte NextService / FSM Studio, vérifier que le panneau s'ouvre sans décalage de z-index au-dessus des tiroirs de travail.
  - `[Command Center]` Effectuer un export via un module partenaire (ex: Saved Search Exporter) et rouvrir l'audit : vérifier qu'une nouvelle ligne apparaît avec l'horodatage, le titre et le nombre de lignes exacts.
  - `[Command Center]` Cliquer sur "Export Audit CSV" : ouvrir le fichier CSV téléchargé et vérifier la présence des colonnes `Timestamp`, `Title`, `Format`, `Row Count`, `Source Module`, `Record Type`.
- **Scénario UAT-02 : Sécurité & Cas Limites (Edge Cases)** :
  - `[Common]` Tester l'injection de formules dans un titre d'export (ex: `=SUM(1,2)` ou `=CMD|...`) : vérifier dans le fichier CSV téléchargé que la valeur est neutralisée avec une apostrophe de protection (`'=SUM(1,2)`).
  - `[Common]` Tester le bouton "Clear" : confirmer l'effacement et vérifier que le compteur d'exports passe immédiatement à 0 et que la table affiche le message d'absence d'exports.
- **Scénario UAT-03 : Cycle de Vie & Zero-Leakage** :
  - `[Common]` Fermer le panneau de l'audit : vérifier l'absence d'écouteurs d'événements globaux résiduels.
  - `[Common]` Désactiver le module dans les Options de RaccoDeck.
- **Pass Criteria (Critères de succès)** :
  - État vide honnête garanti (zéro donnée fictive générée).
  - Neutralisation systématique des formules CSV à l'export.
  - Icônes exclusivement vectorielles SVG (zéro emoji dans l'interface).
- **Fail Signals (Signaux d'échec)** :
  - Affichage des anciens exemples "Open Invoices" ou "Sales Order #SO10423" sur un historique vide.
  - Erreur JavaScript lors de l'ouverture du panneau.
  - Écriture ou transmission de données d'audit vers un serveur externe.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par le projet communautaire *NetSuite Export Tracker* pour la sensibilisation à la confidentialité des données d'entreprise.
- **Gouvernance Clean-Room** : Réimplémentation complète TypeScript conforme au protocole de sécurité et de robustesse des données locales de RaccoDeck.
