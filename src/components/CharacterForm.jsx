import { useState } from 'react'
import { createCharacter, updateCharacter } from '../data'
import { makeAvatar } from '../images'
import { go } from '../router'
import { useSession } from '../session-context'
import { MentionInput } from './MentionInput'
import { Avatar, Modal } from './ui'

export function CharacterForm({ character, close }) {
  const { user, attempt, switchTo } = useSession()
  const [form, setForm] = useState({
    username: character?.username ?? '', displayName: character?.displayName ?? '', bio: character?.bio ?? '',
    avatar: character?.avatar ?? '', private: character?.private ?? false,
  })
  const [busy, setBusy] = useState(false)
  const set = (change) => setForm((f) => ({ ...f, ...change }))

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    const profile = { ...form, username: form.username.normalize('NFC'), displayName: form.displayName.trim(), bio: form.bio.trim() }
    let cid
    const saved = await attempt(async () => {
      if (character) await updateCharacter(character, profile)
      else cid = await createCharacter(user.uid, profile)
    }, character ? 'Profil enregistré.' : 'Personnage créé.')
    if (!saved) return setBusy(false)
    if (cid) await switchTo(cid)
    close()
    go(`u/${profile.username}`)
  }

  return (
    <Modal title={character ? 'Modifier le profil' : 'Nouveau personnage'} close={close}>
      <form className="form" onSubmit={save}>
        <label className="avatar-field">
          <Avatar character={form} size={72} />
          <span className="link">{form.avatar ? 'Changer la photo' : 'Ajouter une photo'}</span>
          <input
            type="file" accept="image/*" hidden
            onChange={async (e) => {
              const file = e.target.files[0]
              if (file) await attempt(async () => set({ avatar: await makeAvatar(file) }))
            }}
          />
        </label>
        <label>Pseudo
          <input
            required maxLength={30} value={form.username} placeholder="prenom.nom" autoCapitalize="none" spellCheck={false}
            onChange={(e) => set({ username: e.target.value.replace(/^@/, '').replace(/\s/g, '.') })}
          />
        </label>
        <label>Nom affiché<input required maxLength={60} value={form.displayName} onChange={(e) => set({ displayName: e.target.value })} /></label>
        <div className="field">
          <span>Bio</span>
          <MentionInput
            multiline rows={3} maxLength={300} value={form.bio} onChange={(bio) => set({ bio })}
            label="Bio" placeholder="@pseudo pour identifier un compte"
          />
        </div>
        <label className="check">
          <input type="checkbox" checked={form.private} onChange={(e) => set({ private: e.target.checked })} />
          <span>Compte privé<small className="muted">Seuls les abonnés acceptés peuvent aimer, commenter et voir les stories. Les autres joueurs voient les publications sur le profil, pas dans leur fil.</small></span>
        </label>
        <button className="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </form>
    </Modal>
  )
}
