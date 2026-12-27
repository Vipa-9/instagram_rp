import { useState } from 'react'
import { deletePlayer } from '../data'
import { plural } from '../format'
import { useSession } from '../session-context'
import { Modal } from './ui'

// `characters` : personnages du joueur. `others` : joueurs à qui les donner.
export function DeletePlayer({ player, characters, others, close }) {
  const { attempt } = useSession()
  const [fate, setFate] = useState('keep') // 'keep' | 'give' | 'delete'
  const [heir, setHeir] = useState(others[0]?.id)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const count = characters.length

  const remove = async (e) => {
    e.preventDefault()
    setBusy(true)
    if (await attempt(() => deletePlayer(player.id, characters, fate, heir), `Joueur ${player.login} supprimé.`)) close()
    else setBusy(false)
  }
  const choice = (value, label) => (
    <label className="check"><input type="radio" name="fate" checked={fate === value} onChange={() => setFate(value)} /><span>{label}</span></label>
  )
  return (
    <Modal title={`Supprimer le joueur ${player.login}`} close={() => !busy && close()}>
      <form className="form" onSubmit={remove}>
        <p>Il n'aura plus accès au site.</p>
        {count > 0 && (
          <fieldset disabled={busy}>
            <legend>{count > 1 ? 'Ses' : 'Son'} {plural(count, 'personnage')} : {characters.map((c) => `@${c.username}`).join(', ')}</legend>
            {choice('keep', 'Laisser en ligne, sans joueur (à attribuer plus tard)')}
            {choice('give', 'Donner à un autre joueur')}
            {fate === 'give' && (
              <select value={heir} onChange={(e) => setHeir(e.target.value)} aria-label="Nouveau joueur">
                {others.map((p) => <option key={p.id} value={p.id}>{p.login}</option>)}
              </select>
            )}
            {choice('delete', 'Supprimer définitivement, avec leurs publications et stories')}
          </fieldset>
        )}
        <label>Tape {player.login} pour confirmer
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="none" autoComplete="off" />
        </label>
        <button className="primary red" disabled={busy || typed.trim().toLowerCase() !== player.login}>{busy ? 'Suppression…' : 'Supprimer le joueur'}</button>
      </form>
    </Modal>
  )
}
