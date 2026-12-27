import { useEffect, useState } from 'react'
import { FiImage, FiX } from 'react-icons/fi'
import { createPost, createStory } from '../data'
import { go } from '../router'
import { useSession } from '../session-context'
import { MentionInput } from './MentionInput'
import { Avatar, Modal } from './ui'

export function Create({ close }) {
  const { me, characters, attempt } = useSession()
  const [kind, setKind] = useState('post')
  const [files, setFiles] = useState([]) // { file, url }
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const story = kind === 'story'
  const max = story ? 1 : 10

  const add = (list) => {
    const added = [...list].filter((f) => f.type.startsWith('image/')).map((file) => ({ file, url: URL.createObjectURL(file) }))
    setFiles((current) => (story ? added.slice(0, 1) : [...current, ...added].slice(0, max)))
  }
  // Coller une image directement (Ctrl+V).
  useEffect(() => {
    const paste = (e) => e.clipboardData.files.length && add(e.clipboardData.files)
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  })

  const send = async (e) => {
    e.preventDefault()
    setBusy(true)
    const list = files.slice(0, max).map((f) => f.file)
    const sent = await attempt(
      () => (story ? createStory(me, list[0], text) : createPost(me, list, text, characters)),
      story ? 'Story publiée pour 24 h.' : 'Publication partagée.',
    )
    if (!sent) return setBusy(false)
    close()
    go(`u/${me.username}`)
    window.dispatchEvent(new Event('published'))
  }

  return (
    <Modal title="Créer" close={() => !busy && close()}>
      <form className="form" onSubmit={send} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files) }}>
        <p className="as"><Avatar character={me} size={28} /> <strong>{me.username}</strong>{me.private && <span className="muted">compte privé</span>}</p>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={!story} onClick={() => setKind('post')}>Publication</button>
          <button type="button" role="tab" aria-selected={story} onClick={() => setKind('story')}>Story</button>
        </div>
        <div className="previews">
          {files.slice(0, max).map(({ url }, i) => (
            <figure key={url}>
              <img src={url} alt={`Photo ${i + 1}`} />
              <button type="button" className="icon" aria-label={`Retirer la photo ${i + 1}`} onClick={() => setFiles(files.filter((f) => f.url !== url))}><FiX /></button>
            </figure>
          ))}
          {files.length < max && (
            <label className="drop">
              <FiImage /><span>{files.length ? 'Ajouter' : 'Choisir, déposer ou coller une image'}</span>
              <input type="file" accept="image/*" multiple={!story} hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} />
            </label>
          )}
        </div>
        <MentionInput
          multiline rows={story ? 2 : 4} maxLength={story ? 300 : 2200} value={text} onChange={setText}
          label={story ? 'Texte de la story' : 'Légende'} placeholder={story ? 'Texte (facultatif)' : 'Écris une légende… @pseudo pour mentionner'}
        />
        <button className="primary" disabled={busy || !files.length}>{busy ? 'Envoi…' : story ? 'Publier la story' : 'Partager'}</button>
      </form>
    </Modal>
  )
}
