# Time Entry Textarea Expander

## 1. Intention & Problème résolu
- **Problème / Irritant NetSuite** : Les formulaires de saisie des temps de NetSuite (Time Tracking, Weekly Timesheet, saisie de temps sur projets et fiches de tâches) proposent par défaut des zones de texte (*textareas*) minuscules (souvent 1 à 2 lignes visibles de hauteur). Rédiger des descriptions détaillées d'activité, des mémos de facturation client ou des notes de suivi de projet est pénible, obligeant les consultants et collaborateurs à faire défiler laborieusement un rectangle étroit sans visibilité globale sur leur texte.
- **Solution RaccoDeck** : *Time Entry Textarea Expander* agrandit automatiquement et intelligemment les zones de texte de mémo et description sur tous les formulaires de saisie de temps reconnus (`time.nl`, `timebill.nl`, etc.). Il offre un confort de lecture optimal avec ajustement dynamique en hauteur, compteur de caractères intégré, préservation stricte des valeurs et sauts de ligne, et un assistant de copie de modèle de temps sécurisé dans le presse-papiers.
- **Architecture & Performance** :
  - **Agrandissement passif non intrusif** : Le module n'altère aucun gestionnaire d'événement de soumission ou de validation native NetSuite. Il applique des styles scoped et observe le DOM avec désabonnement automatique.
  - **Sécurité des données & Zero-Leakage** : Le module ne modifie pas les valeurs de texte brutes et ne déclenche aucun enregistrement automatique en base de données.
  - **Conformité Oracle Redwood** : Utilisation de tokens de mise en page Redwood, boutons SVG vectoriels (`copy`, `refresh`, `close`) et respect de la typographie système.

## 2. Personas Cibles
- **Consultant Fonctionnel & Développeur** : Saisie rapide et confortable des comptes-rendus d'activité détaillés sur les projets clients sans frustration visuelle.
- **Chef de Projet / PMO** : Revue et validation plus lisible des descriptions de temps passées par les équipes.
- **Équipe Facturation & Finance** : Contrôle de la clarté des libellés de facturation avant génération des factures clients basées sur le temps passé (*Time & Materials*).
- **Power User & Collaborateurs** : Gain de temps quotidien sur la saisie de la feuille de temps hebdomadaire (*Weekly Timesheet*).
- **Support & Assistance** : Réduction des erreurs de saisie et troncatures de texte accidentelles.

## 3. Matrice de Compatibilité & Styles UI
| Environnement / Style | Statut | Comportement & Rendu |
| :--- | :---: | :--- |
| **Classic NetSuite** | ✅ Conforme | Agrandissement propre des textareas dans les tableaux de saisie Classic sans briser l'alignement des colonnes d'heures. |
| **Oracle Redwood** | ✅ Conforme | Adaptation moderne avec coins arrondis, bordures Redwood douces et indicateur de focus bleu Redwood. |
| **Next / SuiteExperience** | ✅ Conforme | Détection fluide des formulaires encapsulés dans les iframes Next avec dimensionnement dynamique. |
| **Command Center** | ✅ Compatible | Statut et options configurables depuis le menu des préférences de RaccoDeck. |

## 4. Guide d'Utilisation
- **Activation & Configuration** :
  - Se rendre dans *Options > Modules > Productivity > Time Entry Textarea Expander*.
  - Activer le module.
  - Configurer la hauteur minimale souhaitée (ex: 80px ou 120px) et l'affichage du compteur de caractères.
- **Utilisation au quotidien** :
  1. Ouvrir une page de saisie des temps NetSuite (ex: *Transactions > Employees > Track Time* ou *Weekly Timesheet*).
  2. Dès le chargement, constater que le champ *Memo* / *Description* s'ouvre avec une hauteur confortable permettant de visualiser plusieurs lignes de texte simultanément.
  3. Saisir du texte : la zone s'adapte automatiquement et le compteur affiche la longueur en caractères.
  4. Sauvegarder la ligne ou le formulaire comme habituellement : NetSuite traite l'enregistrement sans aucune altération de données.

## 5. Architecture, Sécurité & Nettoyage (Zero-Leakage)
- **Règle de sécurité stricte** :
  - Le module fonctionne en mode passif et en lecture seule sur le DOM.
  - Il ne dispatch aucun événement de soumission synthétique et ne contourne aucune règle de gestion de projet NetSuite.
- **Nettoyage & Restauration (Cleanup)** :
  - Lors de la désactivation du module ou de la navigation hors de la page, tous les styles d'agrandissement appliqués sont immédiatement retirés.
  - Les dimensions initiales des textareas natives sont rétablies à l'identique.
  - Tous les écouteurs d'événements et abonnements du bus d'observation sont libérés.

## 6. Cahier de Recette UAT (Acceptance Testing) Multi-Style
- **Prérequis** : Disposer des droits de saisie de temps dans NetSuite (*Track Time*).

- **Scénario UAT-01 : Checklist "For Dummies" par Style UI (Agrandissement & Saisie de texte)** :
  - `[Common]` Ouvrir la page de saisie des temps NetSuite (`/app/accounting/transactions/timebill.nl` ou `time.nl`).
  - `[Common]` Localiser la zone de saisie du mémo : constater qu'elle est automatiquement agrandie (hauteur >= 80px) et offre une excellente visibilité.
  - `[Classic]` Sur le thème Classic, vérifier que les colonnes adjacentes (Durée, Client, Projet) restent parfaitement alignées.
  - `[Redwood]` Sur le thème Redwood, vérifier le lissage des bordures et la police système élégante.
  - `[Next]` Dans l'environnement Next, vérifier l'absence de débordement horizontal ou de scrollbar parasite.
  - `[Common]` Saisir un paragraphe de plusieurs lignes avec des retours à la ligne : vérifier que le texte reste visible sans avoir à scroller.
  - `[Common]` Enregistrer la saisie : vérifier que le mémo est persisté fidèlement dans NetSuite avec tous ses sauts de ligne.

- **Scénario UAT-02 : Désactivation et Restauration** :
  - `[Common]` Désactiver le module dans les options RaccoDeck.
  - `[Common]` Revenir sur le formulaire de temps : vérifier le retour immédiat à la taille native par défaut de NetSuite.

## 7. Provenance, Inspirations & Crédits
- Module conçu et maintenu par les contributeurs de RaccoDeck.
- Répond à l'un des besoins ergonomiques les plus plébiscités par les consultants et utilisateurs ERP sur Reddit r/Netsuite.
