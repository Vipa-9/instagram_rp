import { useEffect, useState } from 'react'
import { collection, onSnapshot } from 'firebase/firestore'
import { createPlayer, rows, setOwner, setPlayerAdmin, setVerified } from '../data'
import { db } from '../firebase'
import { plural } from '../format'
import { useSession } from '../session-context'
import { DeleteCharacter } from './DeleteCharacter'
import { DeletePlayer } from './DeletePlayer'
import { ResetPassword } from './ResetPassword'
import { CharacterRow, Empty } from './ui'

export function AdminPage() {
  const { isAdmin } = useSession()
  return isAdmin ? <Admin /> : <Empty title="Réservé à l'admin" />
}

function Admin() {
  const { user, characters, attempt } = useSession()
  const [players, setPlayers] = useState([])
  const [owners, setOwners] = useState(new Map())
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(null)
  const [resetting, setResetting] = useState(null)
  useEffect(() => {
    const stops = [
      onSnapshot(collection(db, 'players'), (snap) => setPlayers(rows(snap).sort((a, b) => a.login.localeCompare(b.login)))),
      onSnapshot(collection(db, 'owners'), (snap) => setOwners(new Map(snap.docs.map((d) => [d.id, d.data().uid])))),
    ]
    return () => stops.forEach((stop) => stop())
  }, [])
  const owned = (uid) => [...owners].filter(([, owner]) => owner === uid).map(([cid]) => cid)

  const create = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    setBusy(true)
    if (await attempt(() => createPlayer(data.get('login'), data.get('password')), 'Compte créé. Transmets l\'identifiant et le mot de passe au joueur.')) form.reset()
    setBusy(false)
  }

  return (
    <div className="narrow admin">
      <h1 className="page-title">Admin</h1>

      <form className="form" onSubmit={create}>
        <h2 className="section">Nouveau joueur</h2>
        <input name="login" required placeholder="Identifiant (ex. : virginie)" aria-label="Identifiant" autoCapitalize="none" autoComplete="off" />
        <input name="password" required minLength={6} placeholder="Mot de passe provisoire (6 caractères min.)" aria-label="Mot de passe provisoire" autoComplete="off" />
        <button className="primary" disabled={busy}>Créer le compte</button>
      </form>

      <h2 className="section">Joueurs</h2>
      {players.map((p) => (
        <div key={p.id} className="row">
          <span className="row-text"><strong>{p.login}</strong><span className="muted">{plural(owned(p.id).length, 'personnage')}{p.admin && ' · admin'}</span></span>
          {p.id !== user.uid && (
            <>
              <button type="button" className="secondary" onClick={() => attempt(() => setPlayerAdmin(p.id, !p.admin))}>{p.admin ? 'Retirer admin' : 'Rendre admin'}</button>
              <button type="button" className="secondary" onClick={() => setResetting(p)}>Mot de passe</button>
              <button type="button" className="secondary danger" onClick={() => setRemoving(p)}>Supprimer</button>
            </>
          )}
        </div>
      ))}

      {resetting && <ResetPassword player={resetting} close={() => setResetting(null)} />}
      {removing && (
        <DeletePlayer
          player={removing} characters={characters.filter((c) => owners.get(c.id) === removing.id)}
          others={players.filter((p) => p.id !== removing.id)} close={() => setRemoving(null)}
        />
      )}

      <h2 className="section">Personnages</h2>
      {[...characters].sort((a, b) => a.username.localeCompare(b.username)).map((c) => (
        <CharacterRow key={c.id} character={c}>
          <label className="check"><input type="checkbox" checked={c.verified} onChange={(e) => attempt(() => setVerified(c.id, e.target.checked))} />Vérifié</label>
          <select value={owners.get(c.id) ?? ''} onChange={(e) => attempt(() => setOwner(c.id, e.target.value), 'Personnage transféré.')} aria-label={`Joueur de ${c.username}`}>
            {!players.some((p) => p.id === owners.get(c.id)) && <option value={owners.get(c.id) ?? ''}>sans joueur</option>}
            {players.map((p) => <option key={p.id} value={p.id}>{p.login}</option>)}
          </select>
          <DeleteCharacter character={c} />
        </CharacterRow>
      ))}
    </div>
  )
}
