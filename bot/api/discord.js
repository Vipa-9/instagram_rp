// Discord appelle cette adresse pour chaque commande, bouton ou formulaire.
import { waitUntil } from '@vercel/functions'
import { MAX_COMMENT } from '../lib/config.js'
import { verifySignature } from '../lib/discord-api.js'

const PRIVATE = 64
const say = (content) => Response.json({ type: 4, data: { content, flags: PRIVATE } })

export async function POST(request) {
  const raw = await request.text()
  if (!verifySignature(raw, request.headers.get('x-signature-ed25519'), request.headers.get('x-signature-timestamp'))) {
    return new Response('signature invalide', { status: 401 })
  }
  const interaction = JSON.parse(raw)
  if (interaction.type === 1) return Response.json({ type: 1 })

  // Sans ce contrôle, l'admin d'un autre serveur aurait accès à /mod.
  if (!interaction.member || !process.env.DISCORD_GUILD_ID || interaction.guild_id !== process.env.DISCORD_GUILD_ID) {
    return say('Ce bot ne fonctionne que sur le serveur du RP.')
  }

  const customId = interaction.data.custom_id ?? ''
  if (interaction.type === 3 && /^(comment|reply):/.test(customId)) {
    return Response.json({
      type: 9,
      data: {
        custom_id: customId,
        title: customId.startsWith('reply:') ? 'Répondre' : 'Commenter',
        components: [{
          type: 18, label: 'Ton commentaire',
          component: { type: 4, custom_id: 'texte', style: 2, max_length: MAX_COMMENT, required: true },
        }],
      },
    })
  }

  // Discord attend une réponse en 3 s : on accuse réception, puis on travaille.
  // Firebase, long à charger, n'est importé qu'ensuite.
  waitUntil(import('../lib/interactions.js').then(({ run }) => run(interaction)).catch((error) => console.error('[bot]', error)))
  return Response.json(interaction.type === 3 ? { type: 6 } : { type: 5, data: { flags: PRIVATE } })
}
