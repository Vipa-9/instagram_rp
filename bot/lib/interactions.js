// Le travail derrière chaque commande et chaque bouton, une fois Discord prévenu.
import { quietly, syncCharacter, syncComment, syncPost, syncStory } from './channel.js'
import { MAX_PHOTOS, UserError, postUrl } from './config.js'
import { api, sleep } from './discord-api.js'
import {
  activeCharacter, addComment, checkCaption, createPost, deletePost, findPlayer, listCharacters, parsePostLink,
  redeemLinkCode, switchCharacter, toggleLike, toggleStoryLike, toggleVerified, whoPlays,
} from './insta.js'
import { preparePhotos } from './photos.js'
import { warnQuota } from './quota.js'

export async function run(interaction) {
  let content
  let failure
  try {
    content = interaction.type === 2 ? await command(interaction) : await onPost(interaction)
  } catch (error) {
    failure = error
    content = error instanceof UserError ? error.message : 'Une erreur est survenue. Réessaie dans un instant.'
    if (!(error instanceof UserError)) console.error('[interaction]', error)
  }
  if (content) await answer(interaction, content)
  await warnQuota(failure)
}

async function answer({ type, application_id: app, token }, content) {
  const hook = `/webhooks/${app}/${token}`
  const body = { content, allowed_mentions: { parse: [] } }
  // Plus rapide que Discord, on reçoit un 404 : il n'a pas encore enregistré
  // l'accusé de réception. On réessaie.
  for (const wait of [500, 1000, 2000, 4000, 0]) {
    try {
      if (type === 3) await api('POST', hook, { ...body, flags: 64 }, false)
      else await api('PATCH', `${hook}/messages/@original`, body, false)
      return
    } catch (error) {
      if (!wait || error.status !== 404) return console.error('[réponse]', error)
      await sleep(wait)
    }
  }
}

const who = (interaction) => interaction.member.user.id

// Bouton « j'aime » (publication ou story), ou fenêtre de commentaire envoyée.
async function onPost(interaction) {
  const [action, cid, pid, replyId] = interaction.data.custom_id.split(':')
  const me = await activeCharacter(who(interaction))
  if (action === 'like') {
    // Même refusé, on resynchronise : la publication a pu disparaître du site.
    await toggleLike(cid, pid, me).finally(() => quietly(syncPost(cid, pid)))
    return
  }
  if (action === 'story') {
    const liked = await toggleStoryLike(cid, pid, me).finally(() => quietly(syncStory(cid, pid)))
    return liked ? `❤️ **@${me.username}** aime cette story. Clique encore pour retirer ton j'aime.` : `**@${me.username}** n'aime plus cette story.`
  }
  if (action !== 'comment' && action !== 'reply') return
  const text = interaction.data.components?.[0]?.component?.value ?? ''
  const id = await addComment(cid, pid, me, text, replyId).finally(() => quietly(syncPost(cid, pid)))
  await quietly(syncComment(cid, pid, id))
  return `Commentaire publié en tant que **@${me.username}**.`
}

async function command(interaction) {
  const { name, options = [], resolved } = interaction.data
  const discordId = who(interaction)
  const get = (key, from = options) => String(from.find((o) => o.name === key)?.value ?? '')

  if (name === 'post') {
    const me = await activeCharacter(discordId)
    const caption = checkCaption(get('legende'))
    const files = Array.from({ length: MAX_PHOTOS }, (_, i) => get(i ? `photo${i + 1}` : 'photo'))
      .filter(Boolean).map((id) => resolved?.attachments?.[id])
    if (!files.length) throw new UserError('Ajoute au moins une photo.')
    const pid = await createPost(me, await preparePhotos(files, me.username), caption)
    await quietly(syncPost(me.id, pid, true))
    const note = me.private ? '\nTon compte est privé : la publication n\'apparaît que sur le site.' : ''
    return `Publié en tant que **@${me.username}** : ${postUrl(me.id, pid)}${note}`
  }
  if (name === 'lier') {
    const player = await redeemLinkCode(discordId, get('code'))
    return `C'est lié au compte joueur **${player.login}**. Choisis ton personnage avec \`/perso\`, puis publie avec \`/post\`.`
  }
  if (name === 'perso') {
    if (get('actif')) {
      const character = await switchCharacter(discordId, get('actif'))
      return `Tu joues maintenant **@${character.username}**, ici et sur le site.`
    }
    const { active, list } = await listCharacters(discordId)
    if (!list.length) throw new UserError('Tu n\'as pas encore de personnage : crée-le sur le site.')
    return `Tes personnages :\n${list.map((c) => `- @${c.username}${c.id === active ? ' (actif)' : ''}`).join('\n')}`.slice(0, 2000)
  }
  if (name === 'mod') return moderate(interaction, options[0], (key) => get(key, options[0]?.options))
  throw new UserError('Commande inconnue.')
}

// Administrateur ou « gérer le serveur » sur Discord, rôle staff, ou admin du site.
async function isStaff(interaction) {
  const { permissions, roles } = interaction.member
  if ((BigInt(permissions) & 0x28n) !== 0n) return true
  if (process.env.DISCORD_STAFF_ROLE_ID && roles.includes(process.env.DISCORD_STAFF_ROLE_ID)) return true
  return (await findPlayer(who(interaction)))?.admin === true
}

async function moderate(interaction, sub, get) {
  if (!(await isStaff(interaction))) throw new UserError('Réservé au staff.')
  if (sub?.name === 'supprimer') {
    const { cid, pid } = parsePostLink(get('lien'))
    await deletePost(cid, pid)
    await quietly(syncPost(cid, pid))
    return 'Publication supprimée du site et de Discord.'
  }
  if (sub?.name === 'verifier') {
    const character = await toggleVerified(get('perso'))
    await quietly(syncCharacter(character.id))
    return `**@${character.username}** ${character.verified ? 'a maintenant le badge vérifié' : 'n\'a plus le badge vérifié'}.`
  }
  if (sub?.name === 'quiest') {
    const { character, player } = await whoPlays(get('perso'))
    if (!player) return `**@${character.username}** n'a pas de joueur.`
    return `**@${character.username}** est joué par **${player.login}**${player.discordId ? ` (<@${player.discordId}>)` : ', sans Discord lié'}.`
  }
  throw new UserError('Commande inconnue.')
}
