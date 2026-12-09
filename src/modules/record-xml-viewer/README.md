# Record XML Viewer

Instant raw XML schema derivation, field structure inspector, and diagnostic link generator for NetSuite records.

---

## 1. Intention & Problème Résolu

### Contexte NetSuite
Dans NetSuite, chaque fiche d'enregistrement (transaction, client, article, écriture de journal, custom record) possède une représentation XML brute sous-jacente accessible via le paramètre natif d'URL `&xml=T` :
- Cette vue XML est indispensable aux développeurs et administrateurs pour inspecter les sous-listes masquées, les identifiants internes exacts (`internalId`), les valeurs brutes avant formatage et les champs non affichés à l'écran.
- Manipuler manuellement l'URL du navigateur pour ajouter ou retirer `&xml=T`, tout en veillant à supprimer le mode édition (`e=T`), est rébarbatif et source d'erreurs d'acheminement.
- Pour les utilisateurs moins techniques, obtenir cette vue brute sans risquer de corrompre l'enregistrement ou de perdre les modifications non sauvegardées est difficile.

### Solution RaccoDeck
Le module `record-xml-viewer` fournit le moteur de dérivation sécurisé et d'accès instantané à la vue XML native :
- **Dérivation d'URL intelligente** : analyse l'URL courante ou l'iframe active, vérifie l'éligibilité de l'enregistrement (protocole HTTPS, nom de domaine NetSuite vérifié, présence d'un ID numérique valide) et génère l'URL canonique `xml=T` en lecture seule.
- **Sécurité et neutralisation du mode édition** : retire automatiquement les indicateurs d'édition (`e=T`) pour garantir l'ouverture en consultation pure sans impact sur les données.
- **Ressources nulles & Zero-Leakage** : 0 requête réseau en tâche de fond, aucun observateur passif, libération intégrale des références à la fermeture.
- **Intégration transparente** : alimente les actions rapides contextuelles de RaccoDeck pour une ouverture en un clic dans un nouvel onglet.

> [!IMPORTANT]
> **NetSuite Next et absence de support `&xml=T`** :
> Dans NetSuite Next (interface Redwood SPA en perpétuel changement et développement actif), le paramètre historique d'URL `&xml=T` **n'est pas supporté** par NetSuite.
> Le module est donc classé `next: 'not-applicable'`, et l'action est automatiquement masquée sur les routes `/next/`.
> Pour NetSuite Next, privilégier les alternatives officielles préconisées :
> - **ID de champ ou d'enregistrement** : Aller dans `Accueil > Définir les préférences > Général` (`Home > Set Preferences > General`), cocher *Afficher les ID internes* (*Show Internal IDs*) ou *Afficher les ID de champ*, puis recharger la page.
> - **IDs SuiteScript standard d'enregistrements et de champs** : Consulter le *SuiteScript Records Browser*.
> - **Champs ou enregistrements personnalisés** : Ouvrir la fiche de personnalisation sous `Personnalisation > Listes, enregistrements et champs` et relever le Script ID.
> - **Structure de page** : Utiliser les outils de développement du navigateur (DevTools / inspection du DOM rendu) ou les modules d'instantané RaccoDeck (`page-snapshot-exporter`, `dom-inspector`).

---

## 2. Personas Cibles

| Persona | Cas d'usage principal | Bénéfice mesurable |
| :--- | :--- | :--- |
| **Developer** | Inspection des noms de balises exacts lors du développement de scripts SuiteScript | Accès immédiat à la structure brute du record |
| **Admin** | Vérification des données transmises via Web Services SOAP ou RESTlets | Comparaison directe entre l'affichage utilisateur et les données brutes |
| **Consultant** | Analyse des champs calculés ou masqués lors d'un diagnostic d'intégration | Localisation instantanée de valeurs introuvables sur l'interface graphique |
| **Finance** | Audit des lignes de taxes et ventilation comptable sur les factures complexes | Lecture transparente des montants bruts non arrondis |
| **Power-User** | Recherche de l'identifiant interne d'une ligne d'article ou d'un contact lié | Autonomie technique sans faire appel au support informatique |
| **Support** | Dépannage rapide lors d'erreurs d'enregistrement ou de synchronisation | Extraction du payload XML natif pour transmission aux équipes techniques |

---

## 3. Guide d'Utilisation & Workflow

1. **Navigation sur un enregistrement** : ouvrir n'importe quel enregistrement NetSuite en mode consultation (ex: commande client, fiche contact, custom record).
2. **Déclenchement de l'action XML** :
   - Depuis la barre d'actions contextuelles ou la palette de commandes (`Ctrl+Shift+P`), sélectionner l'action **View Record XML** (ou utiliser le raccourci dédié).
3. **Consultation des données** :
   - NetSuite ouvre l'arborescence XML complète dans un nouvel onglet sécurisé.
   - Utiliser la recherche du navigateur (`Ctrl+F`) pour retrouver instantanément un champ ou une sous-liste.
4. **Fermeture** : fermer l'onglet XML une fois l'analyse terminée.

---

## 4. Architecture & Budgets de Ressources

### Baux DOM et Cycle de Vie Zero-Leakage
- **Moteur de dérivation** : fonction pure `buildRecordXmlViewerUrl` inspectant le contexte sans altérer le DOM hôte.
- **Budgets de ressources** :
  - **Requêtes réseau** : 0 requête réseau initiée en arrière-plan.
  - **Budget mémoire** : empreinte mémoire nulle en régime de croisière.
  - **Nettoyage automatique** : à la désactivation (`onDisable`), tout bail d'overlay résiduel est libéré et les références effacées.
- **Conformité visuelle** : conformité intégrale avec les directives Oracle Redwood, zéro émoji.

---

## 5. Cahier de Recette UAT "For Dummies" Multi-Style

### [Classic] — Interface Historique NetSuite
1. Naviguer sur une facture sous interface Classic : `/app/accounting/transactions/custinvc.nl?id=123`.
2. Déclencher l'action XML : vérifier que l'URL générée contient bien `custinvc.nl?id=123&xml=T`.
3. Vérifier que la page XML s'affiche avec la structure arborescente standard de NetSuite (`<nlapiRecord>`).

### [Redwood] — Interface Moderne Oracle Redwood
1. Naviguer sur une fiche client sous interface Redwood.
2. Déclencher l'action XML : vérifier que le passage vers la vue XML s'effectue sans conflit de thème ni altération de la session.
3. Vérifier que l'icône de l'action respecte la charte SVG Redwood.

### [Next] — Interface SuiteExperience / Next (Non-applicable / Masqué)
1. Ouvrir un enregistrement sous une route native Next (`/next/...`).
2. Vérifier que l'option d'action XML est automatiquement masquée dans la barre d'actions contextuelles et la palette (`open-record-xml` exclu sur `/next/`).
3. Vérifier que `buildRecordXmlViewerUrl` renvoie `undefined` sur une route native Next dépourvue d'iframe classique, empêchant tout appel infructueux à `&xml=T`.

### [Command Center] — Intégration Workbench & Centre de Contrôle
1. Lancer l'action rapide depuis le panneau contextuel.
2. Constater que l'ouverture s'effectue proprement dans un onglet distinct tout en conservant le formulaire source actif.

### [Common] — Essais Fonctionnels Transversaux
1. **Validation de rejet sur page non-éligible** : exécuter la dérivation sur une page d'accueil ou un rapport générique sans ID : vérifier que le helper renvoie `null` et ne déclenche aucune navigation erronée.
2. **Neutralisation du mode édition** : ouvrir un formulaire en mode édition (`e=T`) : vérifier que l'URL générée retire le paramètre `e=T` pour prévenir toute écriture involontaire.
3. **Zero-Leakage** : désactiver le module : vérifier que l'environnement reste parfaitement propre sans écouteur persistant.
