# Open Popups as Tabs

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : NetSuite ouvre fréquemment de petites fenêtres popup détachées sans onglet pour des actions courantes (consultation d'un enregistrement lié, prévisualisation d'impression, aide sur champ, sélecteurs). Dans un environnement de travail moderne multi-écrans ou avec des gestionnaires d'onglets, ces fenêtres volantes encombrent le bureau et brisent le flux de travail. Cependant, forcer aveuglément l'ouverture en onglet pour toutes les fenêtres casserait les flux d'authentification SSO, OAuth, SAML ou 2FA qui dépendent de `window.opener`.
- **Solution RaccoDeck** : *Open Popups as Tabs* intercepte intelligemment les appels `window.open` et `nlOpenWindow` pour convertir les fenêtres popup de travail NetSuite en véritables onglets de navigateur standards. Il intègre un **sanctuaire d'authentification strict** qui détecte et préserve intactes les popups d'authentification (OAuth, SSO, 2FA, SAML) afin de garantir une sécurité sans faille.

## 2. Personas Cibles
- **Power User / Opérations** : Confort de navigation et organisation par onglets lors du traitement simultané de plusieurs commandes ou fiches clients.
- **Consultant Fonctionnel / ERP** : Évite la prolifération de fenêtres flottantes encombrantes lors des démonstrations et ateliers de paramétrage.
- **Développeur SuiteScript** : Ouverture des aperçus et des pages d'aide directement dans des onglets de l'IDE ou du navigateur.
- **Finance & Comptabilité** : Gestion aisée des rapprochements bancaires et factures sans perdre la fenêtre mère de vue.

## 3. Matrice de Compatibilité
| Axe de compatibilité | Statut | Précisions |
| :--- | :---: | :--- |
| **Modes d'enregistrement** | ✅ Global NetSuite | Intercepte les popups NetSuite déclenchées depuis n'importe quelle page |
| **Interfaces NetSuite** | ✅ Redwood & Classic | Fonctionne avec les appels natifs `nlOpenWindow` et `window.open` |
| **Types d'enregistrements** | ✅ Tous Types | Popups d'enregistrements, d'impressions, d'aides et d'assistants |
| **Contexte de Frame** | ✅ Top Frame & Frames | Gère les déclenchements de popups depuis les iframes de sous-listes |

## 4. Guide d'Utilisation
- **Activation & Fonctionnement Transparent** :
  - Activer dans *Options > Modules > Quality of Life / Navigation*.
  - Une fois activé, le module opère silencieusement en arrière-plan sans nécessiter de configuration additionnelle.
- **Comportement Quotidien** :
  1. Cliquer sur un lien NetSuite ouvrant habituellement une petite fenêtre volante (ex: prévisualisation de transaction, ouverture d'un sous-enregistrement).
  2. Au lieu d'une fenêtre détachée miniature sans barre d'adresse ni onglet, la page s'ouvre comme un nouvel onglet standard dans la fenêtre principale du navigateur.
  3. L'onglet bénéficie des raccourcis habituels (`Ctrl+W` pour fermer, `Ctrl+T`, épinglage, regroupement d'onglets).
- **Sanctuaire d'Authentification Automatique** :
  - Si une popup de connexion externe, d'authentification SuiteCloud OAuth2 ou de validation 2FA/MFA est détectée, le module la laisse s'ouvrir dans sa popup native dédiée pour préserver les échanges `postMessage` et la fermeture automatique post-connexion.

## 5. Cahier de Recette UAT (Acceptance Testing)
- **Données de test anonymisées** : Utiliser un compte Sandbox avec des liens ouvrant des fenêtres popups (ex: aperçu d'enregistrement ou aide).
- **Scénario UAT-01 : Conversion d'une Popup NetSuite Standard (Happy Path)** :
  1. Naviguer sur une page NetSuite contenant un déclencheur popup (ex: clic sur l'icône de loupe/sélecteur d'un champ ou aperçu).
  2. Déclencher l'ouverture :
     - Vérifier qu'AUCUNE fenêtre flottante miniature n'apparaît sur le bureau.
     - Vérifier qu'un nouvel onglet de navigateur s'ouvre dans la fenêtre courante.
     - Vérifier que la page cible s'affiche complètement et correctement.
- **Scénario UAT-02 : Préservation des Flux d'Authentification (Edge Cases)** :
  1. Déclencher un flux OAuth ou une popup d'authentification externe (ex: connexion SuiteCloud, SSO).
  2. Vérifier que la popup s'ouvre bien en tant que fenêtre native volante dédiée, permettant la validation des identifiants et le rappel `window.opener`.
- **Scénario UAT-03 : Cycle de vie & Nettoyage (Cleanup & Zero-Leakage)** :
  1. Désactiver le module dans les Options de RaccoDeck.
  2. Revenir sur la page NetSuite sans rafraîchir :
     - L'interception de `window.open` est immédiatement retirée et la fonction native du navigateur est restaurée.
     - Les liens popup s'ouvrent à nouveau dans leurs dimensions flottantes d'origine.
- **Pass Criteria (Critères de succès)** :
  - Transformation propre des fenêtres flottantes en onglets de navigateur.
  - Zéro perturbation des flux d'authentification et de sécurité NetSuite.
  - Restauration immédiate du comportement standard lors de la désactivation.
- **Fail Signals (Signaux d'échec)** :
  - Blocage silencieux de l'ouverture de fenêtres ou blocage des popups de connexion SSO.
  - Perte de focus ou fermeture inattendue de l'onglet parent.
  - Erreurs de script liées à `window.opener` indéfinie sur les flux sensibles.

## 6. Provenance, Inspirations & Crédits
- **Inspirations déclarées** : Inspiré par la fonctionnalité d'ouverture d'onglets issue de *SuiteAdvanced for NetSuite* (Adam Smith / burkybang), réimplémentée avec un algorithme de détection de sécurité et de sanctuaire OAuth renforcé.
- **Gouvernance Clean-Room** : Réimplémentation TypeScript autonome sous licence MIT, utilisant une interception transparente et réversible sans dépendance tierce.
