import { useState } from 'react'
import { FiTrash2 } from 'react-icons/fi'
import { deleteCharacter } from '../data'
import { useSession } from '../session-context'
import { fold } from '../username'
import { Modal } from './ui'

export function DeleteCharacter({ character, onDeleted }) {
  const { attempt } = useSession()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const remove = async (e) => {
    e.preventDefault()
    setBusy(true)
    if (await attempt(() => deleteCharacter(character), 'Personnage supprimé.')) onDeleted?.()
    else setBusy(false)
  }
  return (
    <>
      <button type="button" className="icon" onClick={() => setOpen(true)} aria-label={`Supprimer ${character.username}`} title="Supprimer ce personnage"><FiTrash2 /></button>
      {open && (
        <Modal title={`Supprimer ${character.username}`} close={() => !busy && setOpen(false)}>
          <form className="form" onSubmit={remove}>
            <p>Ses publications, stories et abonnements seront effacés définitivement. Tape <strong>{character.username}</strong> pour confirmer.</p>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Pseudo à confirmer" autoCapitalize="none" autoComplete="off" />
            <button className="primary red" disabled={busy || fold(typed.trim()) !== fold(character.username)}>{busy ? 'Suppression…' : 'Supprimer définitivement'}</button>
          </form>
        </Modal>
      )}
    </>
  )
}
