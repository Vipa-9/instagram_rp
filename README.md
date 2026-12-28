# Instagram RP

Réseau social fictif pour un serveur Discord de jeu de rôle, sans lien avec Instagram ni Meta.
React + Vite, Firebase (Auth et Firestore, offre gratuite Spark), photos sur Cloudinary (offre gratuite), hébergé sur GitHub Pages :
https://vipa-9.github.io/instagram_rp/

## Mise en route (une seule fois)

Il faut Node 22.12 ou plus récent (`node -v`).

1. **Projet Firebase** : sur https://console.firebase.google.com, créer un projet, sans Google Analytics, en restant sur l'offre Spark.
2. **Authentication** > Commencer > activer **Adresse e-mail/Mot de passe**.
3. **Firestore Database** > Créer une base de données, édition Standard, région en Europe, **mode production**. La région est définitive.
4. **Paramètres du projet** > Général > Vos applications > icône Web `</>`. Copier les valeurs dans `src/firebase-config.js`.
   Elles sont publiques par nature : la sécurité vient de `firestore.rules`.
5. **Règles et index**, dans le dossier du projet (l'identifiant du projet Firebase est dans `.firebaserc`) :

   ```
   npm install
   npx firebase-tools@15 login
   npm run deploy:db
   ```

   Les index mettent quelques minutes à se construire. Tant qu'ils ne sont pas prêts, le fil affiche une erreur.
6. **Premier admin** :
   - Authentication > Ajouter un utilisateur : `virginie@instagram-rp.local` et un mot de passe. Copier son **UID**.
   - Firestore > Commencer une collection `players`, avec pour ID de document cet **UID**, et trois champs :
     `login` (string) `virginie`, `admin` (boolean) `true`, `active` (null).
   - Sur le site, l'identifiant est alors `virginie`.
7. **Cloudinary**, pour les photos (pas de carte bancaire demandée) :
   - Créer un compte sur https://cloudinary.com/signup.
   - https://console.cloudinary.com/app/settings/upload/presets > **Add Upload Preset** :
     - onglet General : Signing mode **Unsigned** ; Disallow public ID **activé** ; Generated public ID : **aléatoire**, sans préfixe ni dossier ;
     - onglet Optimize and Deliver : Allowed formats `webp,jpg` ;
     - onglet Transform : Incoming Transformation `c_limit,w_1080,h_1944`.
   - Copier le nom du preset et le **cloud name** (Settings > API Keys) dans `src/cloudinary-config.js`. Ne jamais y mettre l'API secret.
8. **GitHub** : placer `deploy.yml` dans `.github/workflows/`, puis Settings > Pages > Source : **GitHub Actions**. Le dépôt doit être public pour Pages gratuit.
   Chaque push sur `main` publie ensuite le site.

## Bot Discord

Facultatif : voir [bot/README.md](bot/README.md).

## Travailler en local

```
npm run dev
```

## Au quotidien

- **Ajouter un joueur** : page Admin. Il se connecte avec l'identifiant et le mot de passe provisoire, puis le change dans Compte.
- **Supprimer un joueur** : page Admin. Ses personnages peuvent rester en ligne sans joueur, être donnés à un autre joueur ou être supprimés.
  Sa connexion reste dans Firebase, sans aucun droit ; l'identifiant peut resservir.
- **Mot de passe oublié** : page Admin, bouton « Mot de passe » du joueur. Le site crée une nouvelle connexion, y transfère la fiche et les
  personnages, et `logins/{identifiant}` pointe dessus ; l'ancienne reste dans Authentication, sans droits. Un admin ne peut pas
  réinitialiser le sien : il faut un second admin.
- **Bloquer** : menu ••• d'un profil. Le blocage vaut entre deux personnages, dans les deux sens : abonnements retirés, plus de j'aime, de
  commentaire ni de notification (`firestore.rules` et le bot les refusent), et le site ne les montre plus l'un à l'autre. Un compte public reste
  lisible sans connexion ou avec un autre personnage.
- **Effacer vraiment une photo** : supprimer une publication ou une story la retire du site, mais le fichier reste chez Cloudinary et son adresse
  directe marche encore. L'effacer dans la Media Library, dossier `instagram-rp/<pseudo>`.
- **Envois abusifs** : le nom du preset est visible dans le code du site, donc quelqu'un pourrait envoyer des images sur ton compte Cloudinary
  (sans pouvoir modifier ni supprimer les autres). Dans ce cas, renommer le preset et mettre à jour `src/cloudinary-config.js`.
- **Après une modification de `firestore.rules` ou `firestore.indexes.json`** : relancer `npm run deploy:db`.
  Le push GitHub ne met pas à jour les règles.

## Limites de l'offre gratuite

Firestore : 1 Gio stocké, 50 000 lectures, 20 000 écritures et 20 000 suppressions par jour, 10 Gio de trafic sortant par mois.
Cloudinary : 25 crédits par mois, 1 crédit = 1 Go stocké ou 1 Go affiché. Les photos sont réduites à environ 200 Ko au plus.
Si un quota Firestore journalier est dépassé, le site se bloque jusqu'à sa remise à zéro, sans facture.

## Comptes privés

| | Visiteur non connecté | Joueur non abonné | Abonné accepté |
|---|---|---|---|
| Publications, j'aime et commentaires, sur le profil | non | lecture seule | oui |
| Publications dans le fil | non | non | oui |
| Aimer, commenter | non | non | oui |
| Stories, à la une, listes d'abonnés | non | non | oui |

L'abonnement compte pour chaque personnage. L'admin et le propriétaire du compte voient tout, mais leurs autres personnages
doivent aussi être abonnés pour aimer ou commenter. Tout est appliqué par `firestore.rules`.

En revanche, une personne qui a déjà l'adresse directe d'une photo peut toujours l'ouvrir : Cloudinary ne vérifie pas l'abonnement.
