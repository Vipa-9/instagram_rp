import { useState } from 'react'
import { clampView, cropRect, fillZoom } from '../crop'
import { createCharacter, updateCharacter } from '../data'
import { makeAvatar, openPhoto } from '../images'
import { MAX_LINK, cleanLink } from '../link'
import { go } from '../router'
import { useSession } from '../session-context'
import { Cropper } from './Cropper'
import { MentionInput } from './MentionInput'
import { Avatar, Modal } from './ui'

export function CharacterForm({ character, close }) {
  const { user, attempt, say, switchTo } = useSession()
  const [form, setForm] = useState({
    username: character?.username ?? '', displayName: character?.displayName ?? '', bio: character?.bio ?? '',
    link: character?.link ?? '', linkText: character?.linkText ?? '',
    avatar: character?.avatar ?? '', private: character?.private ?? false,
  })
  const [photo, setPhoto] = useState(null) // nouvelle photo à cadrer : { file, url, width, height, view }
  const [busy, setBusy] = useState(false)
  const set = (change) => setForm((f) => ({ ...f, ...change }))

  const save = async (e) => {
    e.preventDefault()
    const link = cleanLink(form.link)
    if (link === null) return say('Ce lien n\'est pas valable. Exemple : https://exemple.com')
    setBusy(true)
    const profile = {
      ...form, username: form.username.normalize('NFC'), displayName: form.displayName.trim(), bio: form.bio.trim(),
      link, linkText: link && form.linkText.trim(),
    }
    let cid
    const saved = await attempt(async () => {
      if (photo) profile.avatar = await makeAvatar(photo.file, cropRect(photo.view, photo, 1))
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
        {photo && (
          <div className="avatar-crop">
            <Cropper key={photo.url} photo={photo} ratio={1} view={photo.view} onChange={(view) => setPhoto((p) => ({ ...p, view }))} round />
          </div>
        )}
        <label className="avatar-field">
          {!photo && <Avatar character={form} size={72} />}
          <span className="link">{photo || form.avatar ? 'Changer la photo' : 'Ajouter une photo'}</span>
          <input
            type="file" accept="image/*" hidden
            onChange={async (e) => {
              const file = e.target.files[0]
              e.target.value = ''
              if (!file) return
              await attempt(async () => {
                const opened = await openPhoto(file)
                setPhoto({ ...opened, view: clampView({ zoom: fillZoom(opened, 1), x: 0.5, y: 0.5 }, opened, 1) })
              })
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
        <label>Lien
          <input
            inputMode="url" maxLength={MAX_LINK} value={form.link} placeholder="https://…" autoCapitalize="none" spellCheck={false}
            onChange={(e) => set({ link: e.target.value })}
          />
        </label>
        {form.link.trim() && (
          <label>Texte du lien
            <input maxLength={60} value={form.linkText} placeholder="Sans texte : le nom du site" onChange={(e) => set({ linkText: e.target.value })} />
          </label>
        )}
        <label className="check">
          <input type="checkbox" checked={form.private} onChange={(e) => set({ private: e.target.checked })} />
          <span>Compte privé<small className="muted">Seuls les abonnés acceptés peuvent aimer, commenter et voir les stories. Les autres joueurs voient les publications sur le profil, pas dans leur fil.</small></span>
        </label>
        <button className="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </form>
    </Modal>
  )
}
