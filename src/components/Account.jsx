import { useState } from 'react'
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth'
import { auth } from '../firebase'
import { signIn } from '../data'
import { getLinkCode, hasBot, unlinkDiscord } from '../discord'
import { go } from '../router'
import { useSession } from '../session-context'
import { UnblockButton } from './Profile'
import { CharacterRow } from './ui'

const field = (form, name) => new FormData(form).get(name)

export function LoginPage() {
  const { user } = useSession()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    setBusy(true)
    setError('')
    try {
      await signIn(auth, field(form, 'login'), field(form, 'password'))
      go('')
    } catch (err) {
      setError(err.code === 'auth/too-many-requests' ? 'Trop d\'essais. Réessaie dans quelques minutes.'
        : ['auth/network-request-failed', 'unavailable'].includes(err.code) ? 'Connexion impossible. Vérifie ton réseau.'
          : 'Identifiant ou mot de passe incorrect.')
    }
    setBusy(false)
  }
  if (user) return <div className="login"><p>Tu es connecté(e).</p><a href="#/">Aller à l'accueil</a></div>
  return (
    <div className="login">
      <h1 className="wordmark">Instagram RP</h1>
      <form className="form" onSubmit={submit}>
        <input name="login" required placeholder="Identifiant joueur" aria-label="Identifiant joueur" autoComplete="username" autoCapitalize="none" />
        <input name="password" type="password" required placeholder="Mot de passe" aria-label="Mot de passe" autoComplete="current-password" />
        <button className="primary" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      <p className="muted">
        Site de jeu de rôle privé, sans lien avec Instagram ni Meta. N'utilise pas ton vrai mot de passe Instagram :
        ton identifiant t'est donné par l'admin du serveur.
      </p>
    </div>
  )
}

function DiscordLink() {
  const { player, attempt } = useSession()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (action, done) => {
    setBusy(true)
    await attempt(action, done)
    setBusy(false)
  }
  return (
    <div className="form">
      <h2 className="section">Discord</h2>
      <p>{player.discordId
        ? 'Ton Discord est lié : publie avec /post, et change de personnage avec /perso.'
        : 'Lie ton Discord pour publier, aimer et commenter depuis le serveur.'}</p>
      {code && !player.discordId && <p role="status">Tape ceci sur le serveur Discord dans les 10 minutes : <strong>/lier {code}</strong></p>}
      {player.discordId
        ? <button type="button" className="secondary" disabled={busy} onClick={() => run(async () => { await unlinkDiscord(); setCode('') }, 'Discord délié.')}>Délier mon Discord</button>
        : <button type="button" className="secondary" disabled={busy} onClick={() => run(async () => setCode(await getLinkCode()))}>{code ? 'Nouveau code' : 'Lier mon Discord'}</button>}
    </div>
  )
}

function BlockedAccounts() {
  const { me, blocked, byId } = useSession()
  const list = [...blocked].map((id) => byId.get(id)).filter(Boolean)
  if (!list.length) return null
  return (
    <div className="list">
      <h2 className="section">Comptes bloqués par @{me.username}</h2>
      {list.map((c) => <CharacterRow key={c.id} character={c}><UnblockButton character={c} /></CharacterRow>)}
    </div>
  )
}

export function AccountPage() {
  const { user, player, attempt, logout } = useSession()
  const [busy, setBusy] = useState(false)
  if (!user) return <LoginPage />
  const change = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    setBusy(true)
    const changed = await attempt(async () => {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, field(form, 'current')))
      await updatePassword(user, field(form, 'next'))
    }, 'Mot de passe changé.')
    if (changed) form.reset()
    setBusy(false)
  }
  return (
    <div className="narrow">
      <h1 className="page-title">Mon compte joueur</h1>
      <p>{player ? <>Connecté(e) en tant que <strong>{player.login}</strong>.</> : 'Ce compte n\'a plus accès au site. Si l\'admin vient de réinitialiser ton mot de passe, déconnecte-toi puis reconnecte-toi avec le nouveau.'}</p>
      {hasBot && player && <DiscordLink />}
      <BlockedAccounts />
      <form className="form" onSubmit={change}>
        <h2 className="section">Changer de mot de passe</h2>
        <input name="current" type="password" required placeholder="Mot de passe actuel" aria-label="Mot de passe actuel" autoComplete="current-password" />
        <input name="next" type="password" required minLength={6} placeholder="Nouveau mot de passe" aria-label="Nouveau mot de passe" autoComplete="new-password" />
        <button className="primary" disabled={busy}>Changer</button>
      </form>
      <button type="button" className="secondary" onClick={logout}>Se déconnecter</button>
    </div>
  )
}
