# Transaction Journey Map

## 1. Intention & Problème résolu

Une facture peut réunir plusieurs commandes, chacune expédiée en plusieurs fois. Le panneau **Journey** permet de retrouver ces commandes et leurs expéditions depuis la facture. Il présente aussi les étapes des achats, de la commande fournisseur au règlement.

## 2. Personas Cibles

- **Service client** — ouvrir une expédition pendant un appel sur une facture.
- **Opérations logistiques et comptabilité** — retrouver quelle commande est à l’origine d’une expédition ou d’une facture.
- **Support, administrateurs et consultants NetSuite** — distinguer les liens visibles sur la fiche des relations que NetSuite a confirmées.
- **Développeurs SuiteScript** — consulter les identifiants et les sources de chaque relation dans le rapport JSON.

## 3. Matrice de Compatibilité & Styles UI

| Environnement | État | Point à vérifier sur la fiche |
| --- | --- | --- |
| Classic | À qualifier | Position de l’onglet et accès aux actions de l’en-tête. |
| Redwood | À qualifier | Coexistence avec les panneaux et les dialogues natifs. |
| Next | À qualifier | Navigation entre transactions et retrait du panneau à la sortie de la fiche. |

## 4. Guide d'Utilisation

1. Activez **Transaction Journey Map** dans les options de RaccoDeck, puis ouvrez une transaction en consultation. Par défaut, un onglet **Journey** apparaît au bord droit. L’en-tête et les champs NetSuite restent à leur place.
2. Dans Next, cliquez sur l’icône de parcours **Transaction Journey Map**, sous les onglets natifs à droite. C’est la même icône que dans **RaccoDeck → Tools → Transaction Journey Map**. Ce raccourci est prévu pour les opportunités, devis, commandes clients, expéditions, factures, paiements clients, autorisations de retour, réceptions et avoirs en consultation. Il apparaît lorsque le formulaire intégré correspond à la pièce ouverte et que la barre latérale est disponible. Sur les formulaires standard, utilisez l’onglet **Journey** au bord droit.
3. Depuis une facture, repérez les expéditions. **Via sales order** indique la commande source lorsque NetSuite permet de l’établir. Une commande peut avoir plusieurs expéditions. Pour connaître les quantités facturées, consultez les lignes de la facture. Cliquez sur le numéro d’une pièce pour l’ouvrir dans un nouvel onglet.
4. **Refresh visible evidence** relit les éléments de la fiche. **Read related txns** relance la recherche des relations. **Details**, **Copy JSON** et **Copy Markdown** permettent d’examiner ou de partager les résultats.
5. Fermez le panneau avec le bouton de fermeture ou Échap. La réouverture sur la même fiche conserve la lecture. Si vous choisissez le démarrage ouvert dans les options, le panneau commence par les éléments de la fiche et **Read related txns** lance la recherche.

Depuis un paiement client, ouvrez **Journey** pour voir les factures auxquelles ce paiement est appliqué. Le panneau indique la facture d’origine de chaque commande, puis les devis et opportunités que NetSuite permet de retrouver. Une expédition apparaît sous la commande qui l’a générée. Si le paiement couvre plusieurs factures, **Copy Markdown** et **Copy JSON** conservent les différents chemins.

## 5. Périmètre Sécuritaire & Suppression d'Arborescence

Le tiroir ouvert depuis la barre de droite de Next fonctionne en lecture seule. Sur les formulaires qui proposent la suppression de données de test, cette option avancée est désactivée par défaut. Lorsqu’elle est activée, la transaction courante et les pièces présentées uniquement pour situer une commande sont exclues de la sélection. L’action demande une confirmation.

Les liens du tiroir et des exports affichent le type de pièce et son numéro de document. Un titre NetSuite disponible apparaît en texte secondaire. Lorsque la fiche fournit uniquement une date ou un identifiant technique, le lien affiche le type de pièce. Les relations du graphe indiquent la pièce intermédiaire vérifiée et servent uniquement à la navigation. Une réception liée à son autorisation de retour apparaît dans le parcours client.

## 6. Cahier de Recette UAT Multi-Style

- [Common] Ouvrir une commande sur une fiche de test. Vérifier le titre, les boutons et les champs avant et après l’apparition de l’onglet. À l’état replié, aucune lecture des relations ne doit démarrer.
- [Common] Ouvrir une facture regroupant deux commandes dont une avec plusieurs expéditions. Vérifier les numéros et les commandes indiquées contre les liens natifs. Contrôler aussi un rôle à visibilité limitée et une facture sans commande identifiable.
- [Common] Fermer pendant le chargement, rouvrir puis appuyer sur Échap. Vérifier le retour du focus à l’onglet. Ouvrir **Details** et vérifier qu’un premier Échap ferme les détails et qu’un second ferme le parcours.
- [Classic] Vérifier que l’onglet reste accessible après le défilement du formulaire et que les actions natives conservent leur position.
- [Redwood] Ouvrir un dialogue natif puis le fermer au clavier. Contrôler la priorité du dialogue et la lisibilité du parcours sur une fenêtre étroite.
- [Next] Ouvrir le tiroir depuis son icône sur une opportunité, puis depuis **RaccoDeck → Tools → Transaction Journey Map** sur un devis et un paiement. Vérifier le clic, le clavier et les onglets natifs sur les barres à une et à deux icônes. Suivre le lien d’une facture à une autorisation de retour et contrôler le numéro affiché. Après un changement de fiche, vérifier que les résultats correspondent à la nouvelle pièce. Désactiver le module et vérifier que ses contrôles disparaissent.

## 7. Provenance, Inspirations & Crédits

Le besoin de retrouver les expéditions depuis une facture a été discuté dans [la communauté NetSuite](https://www.reddit.com/r/Netsuite/comments/1yhprcj/). Parmi les références du module figurent NetSuite Transaction Tree de Waleed Bin Khalid, NetSuite Related Records Pro, NetSuite Utils de George Harrington, [le Record Inspector de SuitePreferences](https://suitepreferences.com/docs/record-inspector/) de Caleb Moore et SuiteAdvanced d’Adam Smith (burkybang). Le code du module appartient au projet RaccoDeck et est distribué sous licence MIT.
