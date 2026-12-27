// Déclare les commandes du bot sur le serveur Discord. À relancer si elles changent.
const { DISCORD_APP_ID: app, DISCORD_BOT_TOKEN: token, DISCORD_GUILD_ID: guild } = process.env
if (!app || !token || !guild) {
  console.error('Renseigne DISCORD_APP_ID, DISCORD_BOT_TOKEN et DISCORD_GUILD_ID dans bot/.env')
  process.exit(1)
}
const text = (name, description, required = true, extra = {}) => ({ type: 3, name, description, required, ...extra })
const photo = (name, description, required = false) => ({ type: 11, name, description, required })
const sub = (name, description, option) => ({ type: 1, name, description, options: [option] })
const perso = text('perso', 'Le @ du personnage')

const commands = [
  {
    name: 'post',
    description: 'Publier sur Instagram RP avec ton personnage actif',
    options: [
      photo('photo', 'La photo', true),
      text('legende', 'La légende, avec @pseudo pour mentionner', false, { max_length: 2200 }),
      ...Array.from({ length: 9 }, (_, i) => photo(`photo${i + 2}`, `Photo ${i + 2} du carrousel`)),
    ],
  },
  { name: 'lier', description: 'Lier ton compte joueur du site à ton Discord', options: [text('code', 'Le code affiché sur le site, page Compte')] },
  { name: 'perso', description: 'Voir tes personnages ou changer de personnage actif', options: [text('actif', 'Le @ du personnage à jouer', false)] },
  {
    name: 'mod',
    description: 'Modération (staff)',
    // Masquée par défaut. Pour un rôle staff : Paramètres du serveur > Intégrations.
    default_member_permissions: '32',
    options: [
      sub('supprimer', 'Supprimer une publication', text('lien', 'Le lien de la publication')),
      sub('verifier', 'Donner ou retirer le badge vérifié', perso),
      sub('quiest', 'Voir le joueur derrière un personnage', perso),
    ],
  },
]

const response = await fetch(`https://discord.com/api/v10/applications/${app}/guilds/${guild}/commands`, {
  method: 'PUT',
  headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (https://discord.com, 1.0)' },
  body: JSON.stringify(commands),
})
if (!response.ok) {
  console.error(`Échec (${response.status})`, await response.text())
  process.exit(1)
}
console.log(`${commands.length} commandes enregistrées.`)
