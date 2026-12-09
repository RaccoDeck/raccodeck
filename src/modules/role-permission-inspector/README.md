# Role & Permission Inspector

## 1. Intention et limites

L’inspecteur décrit le contexte et les contrôles présents dans le DOM. Il ne lit
pas les permissions effectives du compte, ne confirme pas l’identité du rôle et
ne réalise aucun audit des accès ou de séparation des tâches. Les droits restent
**inconnus**, même si des boutons Edit ou Delete sont présents.

## 2. Personas

Administrateurs, support, consultants et développeurs peuvent utiliser ces
observations pour préparer un diagnostic. Toute décision de droits nécessite une
source de permissions indépendante et vérifiée.

## 3. Compatibilité déclarée

Le module est manuel, en lecture et désactivé par défaut. Le manifeste conserve
Classic, Redwood et Next à `needs-uat`. La cible de contenu passe par le service
partagé de documents, y compris un document Classic embarqué admissible.
Les fixtures ne qualifient ni le compte ni son DOM réel.

## 4. Guide d’utilisation

1. Ouvrir le panneau depuis le Workbench ou le centre de commandes.
2. Lire le libellé de rôle observé (non authentifié), le contexte d’URL, les
   contrôles détectés et les compteurs de contrôles de formulaire.
3. Un contrôle absent signifie « non observé », jamais un refus de permission.
   Les libellés de boutons personnalisés ne prouvent pas leur origine SuiteScript
   ou Workflow. Le module ne clique aucun bouton métier.
4. L’onglet de comparaison contient cinq profils fixes **illustratifs**, pas les
   rôles du compte ni des imports utilisateur. Leurs noms et IDs sont conservés.
   Une permission absente ou mal formée reste `Unknown`. Un `None` explicitement
   fourni dans un exemple reste distinct. Les différences connues et les inconnus
   sont comptés séparément.
5. Copier les observations Markdown ou JSON sur action explicite. Les anciens
   champs `canView/canEdit/canDelete/canCreate/canTransform` du JSON représentent
   seulement les observations, pas des autorisations. La provenance ajoute source,
   date de capture et état `unknown`. Les exemples ont une source séparée
   `illustrative-role-profiles`, un état `estimated` et aucune date d’observation
   de compte inventée.
6. Les diagnostics contiennent le contexte d’URL et les libellés observés.
   Vérifier leur contenu avant de les partager. Aucun export distant automatique.

## 5. Recette prévue, cleanup et critères

Ces scénarios sont à exécuter ultérieurement sur le build exact, avec navigateur,
mode, rôle et preuve enregistrés. L’UAT authentifiée reste **non exécutée**.

- **UAT-01 — Observation** : ouvrir une fiche de démo avec des contrôles Edit/Delete.
  Vérifier leur présence observée et des permissions toujours inconnues. Sans
  libellé de rôle, afficher une inconnue. Un bouton Save seul ne devient pas Edit.
- **UAT-02 — Exemples et données partielles** : comparer deux profils illustratifs,
  filtrer, puis vérifier sur fixture une entrée absente, invalide ou explicitement
  None. Aucun inconnu ne doit être présenté comme refus ou correspondance.
- **UAT-03 — Export** : vérifier que Markdown/JSON annoncent les limites et la
  provenance, conservent les libellés complets et ne contiennent aucun verdict
  d’audit de droits déduit des boutons.
- **UAT-04 — Cleanup et coexistence** : fermer puis désactiver le panneau.
  Le conteneur et ses contrôles appartiennent au shell partagé ; le composant
  n’ajoute ni observer, timer ni listener global. Vérifier l’absence d’overlay
  orphelin et la conservation des autres modules et contrôles NetSuite.
- **UAT-05 — Présentation** : EN/FR, clair/sombre, petit écran, labels associés,
  en-têtes de tableau et navigation clavier. Pas de qualification visuelle live
  déduite des seules fixtures.

Les tests de [vérité des résultats](../../../tests/permission-result-truth.test.ts)
et du [module](../../../tests/role-permission-inspector.test.ts) couvrent les
contrats locaux. Signaux d’échec : droit affirmé depuis le DOM, exemple présenté
comme donnée du compte, inconnue transformée en None ou contrôle métier modifié.

## 6. Provenance, inspirations et crédits

Voir les déclarations [d’inspiration](module.inspirations.ts) et
[de contribution](module.contributors.ts). Ces déclarations ne prouvent ni un
auteur individuel, ni une filiation de code. Aucun crédit ou statut de
qualification supplémentaire n’est déduit par cette correction.
