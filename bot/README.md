# Bot Discord d'Instagram RP

Publie les photos du site dans un salon Discord, et permet de publier, aimer et commenter depuis Discord.
C'est un petit projet Vercel gratuit, à part du site, qui reste sur GitHub Pages.

- **Site → Discord** : après chaque action, le site envoie au bot l'identifiant de la publication. Le bot relit Firestore et met le salon à jour.
- **Discord → site** : le bot écrit dans Firestore avec une clé de compte de service. Elle contourne `firestore.rules` : c'est `lib/insta.js` qui vérifie les droits.
- **Comptes privés** : leurs publications ne vont jamais dans le salon. Un compte qui devient privé en est retiré, sauf ses stories déjà annoncées.
- **Abonnements, blocages et déblocages** : annoncés dans un seul fil du salon, y compris ceux des comptes privés, une fois la demande acceptée.
  L'annonce reste après un désabonnement, qui n'est pas annoncé, ou un déblocage, annoncé à la suite. Si le lien est refait, la nouvelle annonce remplace l'ancienne.
- **Stories** : celles des comptes publics arrivent dans le salon, avec leurs textes écrits sous la photo. Une publication partagée en story y apparaît avec sa photo et un lien ; supprimée, elle retire l'annonce. L'annonce reste dans le salon pour garder une trace, même après 48 h ou si le compte passe en privé ; seule la suppression de la story ou du perso la retire.
  Le bouton ❤️ répond en privé et n'affiche aucun compteur : sur le site, seul l'auteur voit les j'aime de sa story.

Aucune règle ni index Firestore à redéployer.

## Mise en route

1. **Application Discord** : sur https://discord.com/developers/applications, crée une application réservée à ce bot (pas celle de Gazouille).
   - *General Information* : note **Application ID** et **Public Key**.
   - *Bot* : génère le **token**. Il ne se partage jamais.
   - *OAuth2 > URL Generator* : coche `bot` et `applications.commands`, puis *Voir les salons*, *Envoyer des messages*, *Intégrer des liens*, *Voir les anciens messages*, *Créer des fils publics*, *Envoyer des messages dans les fils* et *Gérer les fils*. Ouvre le lien pour inviter le bot.
2. **Identifiants Discord** : active le mode développeur, puis clic droit > Copier l'identifiant sur le serveur et sur le salon des publications. Le bot doit pouvoir écrire dans ce salon.
3. **Clé Firebase** : console Firebase > Paramètres du projet > **Comptes de service** > **Générer une nouvelle clé privée**.
   Ce fichier donne tous les droits sur la base : ne le mets ni sur GitHub ni sur Discord.
4. **Vercel** : importe le dépôt, avec **Root Directory** = `bot`. Dans *Environment Variables*, ajoute les variables de `.env.example`.
   Sans accès au dépôt depuis Vercel : lance `npx vercel --prod` dans `bot/`, ajoute les variables, puis relance-le.
   Pour `FIREBASE_SERVICE_ACCOUNT`, colle tout le contenu du fichier JSON. Déploie.
5. **Relier Discord** : *General Information > Interactions Endpoint URL* : `https://ADRESSE-DU-BOT/api/discord`. Discord vérifie l'adresse à l'enregistrement.
6. **Commandes** : copie `.env.example` en `.env`, remplis les valeurs Discord, puis dans `bot/` :

   ```
   npm install
   npm run commandes
   ```
7. **Relier le site** : mets `https://ADRESSE-DU-BOT` dans `src/bot-config.js`, puis pousse sur `main`. Le bloc Discord apparaît dans la page Compte.

Le bot reste affiché hors ligne dans la liste des membres : c'est normal, il n'a pas de connexion permanente.

## Commandes

| Commande | Effet |
|---|---|
| `/lier code` | Lie le compte joueur (code sur le site, page Compte) |
| `/perso [actif]` | Liste ses personnages ou en change, ici et sur le site |
| `/post photo [legende] [photo2…photo10]` | Publie avec le personnage actif, photos entières |
| Boutons ❤️, 💬 et Répondre | Aimer, commenter et répondre avec le personnage actif |
| `/mod supprimer lien` | Supprime une publication du site et du salon |
| `/mod verifier perso` | Donne ou retire le badge vérifié |
| `/mod quiest perso` | Montre le joueur derrière un personnage |

`/mod` est réservé aux personnes qui peuvent gérer le serveur et aux admins du site. Pour un rôle staff : renseigne `DISCORD_STAFF_ROLE_ID`,
puis autorise ce rôle dans Paramètres du serveur > Intégrations.

## Bon à savoir

- Chaque nouveau commentaire arrive dans un fil ouvert sous la publication. Supprimé du site, il en part.
  Il arrive dans le salon si la publication n'y est pas (trop ancienne) ou si le bot n'a pas les droits sur les fils.
- Un message tapé directement dans le fil reste sur Discord : pour commenter sur le site, il faut passer par 💬 ou **Répondre**.
- Le fil « Abonnements et blocages » s'ouvre au premier abonnement ou blocage. Supprimé à la main, il est recréé au suivant.
  Sans les droits sur les fils, ces annonces ne sont pas envoyées.
- Les publications d'avant l'arrivée du bot n'y sont pas envoyées.
- Si le bot est en panne, le site continue de marcher, mais le salon peut prendre du retard. Un ❤️ ou un commentaire remet la publication à jour.
- Quand le quota gratuit de Firebase est épuisé, le bot l'annonce une fois par jour dans le salon et prévient `DISCORD_ADMIN_ID` en message privé. Une tâche planifiée (`api/quota.js`) le vérifie toutes les 30 minutes, même si personne n'utilise le bot.
  Il lui faut le droit *Voir les anciens messages* : sans lui, il ne peut pas savoir si l'annonce du jour est déjà partie, et ne l'envoie pas dans le salon.
- `npm test` lance les tests sur l'émulateur Firebase (il faut Java 21 ou plus récent), sans toucher aux vraies données.
