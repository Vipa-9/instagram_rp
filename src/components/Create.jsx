import { useEffect, useState } from 'react'
import { FiImage, FiX } from 'react-icons/fi'
import { clampRatio, clampView, cropRect, fillZoom } from '../crop'
import { createPost, createStory } from '../data'
import { openPhoto, openThumb } from '../images'
import { go } from '../router'
import { useSession } from '../session-context'
import { CARD, WHOLE as WHOLE_STORY } from '../story-design'
import { Cropper } from './Cropper'
import { MentionInput } from './MentionInput'
import { StoryEditor } from './StoryEditor'
import { Avatar, Modal, Spinner } from './ui'

const FORMATS = [['original', 'Original'], [1, 'Carré'], [3 / 4, 'Portrait'], [1.91, 'Paysage']]
const NEW_DESIGN = { place: WHOLE_STORY, background: 'flou', layers: [] }
const WHOLE = { zoom: 1, x: 0.5, y: 0.5 }

// `shared` : publication à partager en story, à la place d'une photo.
export function Create({ close, shared }) {
  const { me, characters, attempt } = useSession()
  const [kind, setKind] = useState(shared ? 'story' : 'post')
  const [photos, setPhotos] = useState([]) // { file, url, width, height, view }
  const [selected, setSelected] = useState(0)
  const [format, setFormat] = useState('original')
  const [design, setDesign] = useState(shared ? { ...NEW_DESIGN, place: CARD, post: shared } : NEW_DESIGN)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const story = kind === 'story'
  const max = story ? 1 : 10

  const list = photos.slice(0, max)
  // Un seul format par publication : toutes les photos partagent le même cadre.
  const ratio = format === 'original' ? (photos[0] ? clampRatio(photos[0].width / photos[0].height) : 1) : format
  const index = Math.min(selected, list.length - 1)
  const photo = list[index]
  const view = photo && clampView(photo.view, photo, ratio)
  const setView = (next) => setPhotos((all) => all.map((p) => (p.url === photo.url ? { ...p, view: next } : p)))
  const filled = (p, r) => ({ ...WHOLE, zoom: fillZoom(p, r) })

  const add = (files) => attempt(async () => {
    const images = [...files].filter((f) => f.type.startsWith('image/'))
    const added = (await Promise.all(images.slice(0, max).map(openPhoto)))
      .map((p) => ({ ...p, view: format === 'original' ? WHOLE : filled(p, format) }))
    setPhotos((current) => (story ? added.slice(0, 1) : [...current, ...added].slice(0, max)))
    if (story) setDesign((d) => ({ ...d, place: WHOLE_STORY })) // les textes déjà écrits restent
    if (!story && added.length) setSelected(Math.min(photos.length, max - 1))
  })
  const remove = (url) => {
    const at = photos.findIndex((p) => p.url === url)
    setPhotos(photos.filter((p) => p.url !== url))
    if (at < selected) setSelected(selected - 1)
  }
  // « Original » montre les photos entières ; un autre format les fait remplir le cadre.
  const chooseFormat = (value) => {
    setFormat(value)
    setPhotos((all) => all.map((p) => ({ ...p, view: value === 'original' ? WHOLE : filled(p, value) })))
  }

  useEffect(() => {
    if (shared) attempt(async () => setPhotos([{ ...await openThumb(shared), view: WHOLE }]))
    // La publication ne change pas tant que la fenêtre est ouverte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Coller une image directement (Ctrl+V).
  useEffect(() => {
    if (shared) return
    const paste = (e) => e.clipboardData.files.length && add(e.clipboardData.files)
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  })

  const send = async (e) => {
    e.preventDefault()
    setBusy(true)
    const sent = await attempt(
      () => (story ? createStory(me, list[0], design, characters) : createPost(
        me, list.map((p) => ({ file: p.file, crop: cropRect(clampView(p.view, p, ratio), p, ratio) })), ratio, text, characters,
      )),
      story ? 'Story publiée pour 48 h.' : 'Publication partagée.',
    )
    if (!sent) return setBusy(false)
    close()
    go(`u/${me.username}`)
    window.dispatchEvent(new Event('published'))
  }

  return (
    <Modal title={shared ? 'Partager en story' : 'Créer'} close={() => !busy && close()} className={`create ${story && photo ? 'wide-modal' : ''}`}>
      <form className="form" onSubmit={send} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!shared) add(e.dataTransfer.files) }}>
        <p className="as"><Avatar character={me} size={28} /> <strong>{me.username}</strong>{me.private && <span className="muted">compte privé</span>}</p>
        {!shared && (
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={!story} onClick={() => setKind('post')}>Publication</button>
            <button type="button" role="tab" aria-selected={story} onClick={() => setKind('story')}>Story</button>
          </div>
        )}
        {shared && !photo && <Spinner />}
        {!story && photo && (
          <div className="crop-tools">
            <div className="formats" role="group" aria-label="Format">
              {FORMATS.map(([value, label]) => (
                <button type="button" key={label} aria-pressed={format === value} onClick={() => chooseFormat(value)}>{label}</button>
              ))}
            </div>
            <Cropper key={photo.url} photo={photo} ratio={ratio} view={view} onChange={setView} />
            <div className="formats" role="group" aria-label="Cadrage de cette photo">
              <button type="button" aria-pressed={view.zoom === 1} onClick={() => setView(WHOLE)}>Photo entière</button>
              <button type="button" onClick={() => setView(filled(photo, ratio))}>Remplir le cadre</button>
            </div>
          </div>
        )}
        {story && photo && <StoryEditor key={photo.url} photo={photo} design={design} onChange={setDesign} />}
        {!shared && <div className={`previews ${photo ? 'strip' : ''}`}>
          {!story && list.map(({ url }, i) => (
            <figure key={url} className={i === index ? 'on' : ''}>
              <button type="button" className="preview" onClick={() => setSelected(i)} aria-label={`Régler la photo ${i + 1}`}>
                <img src={url} alt="" />
              </button>
              <button type="button" className="icon" aria-label={`Retirer la photo ${i + 1}`} onClick={() => remove(url)}><FiX /></button>
            </figure>
          ))}
          {(story || list.length < max) && (
            <label className={`drop ${story && photo ? 'replace' : ''}`}>
              <FiImage /><span>{!photo ? 'Choisir, déposer ou coller une image' : story ? 'Changer la photo' : 'Ajouter'}</span>
              <input type="file" accept="image/*" multiple={!story} hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} />
            </label>
          )}
        </div>}
        {!story && (
          <MentionInput
            multiline rows={4} maxLength={2200} value={text} onChange={setText}
            label="Légende" placeholder="Écris une légende… @pseudo pour mentionner"
          />
        )}
        <button className="primary" disabled={busy || !list.length}>{busy ? 'Envoi…' : story ? 'Publier la story' : 'Partager'}</button>
      </form>
    </Modal>
  )
}
