import { useImperativeHandle, useRef, useState } from 'react'
import { useSession } from '../session-context'
import { fold } from '../username'
import { Avatar } from './ui'

// Champ de texte avec suggestions de personnages après un @.
export function MentionInput({ ref, value, onChange, multiline = false, label, ...props }) {
  const { characters, isHidden } = useSession()
  const input = useRef(null)
  const [mention, setMention] = useState(null) // { start, search }
  const [selected, setSelected] = useState(0)

  const needle = mention && fold(mention.search)
  const matches = mention
    ? characters.filter((c) => !isHidden(c.id) && (fold(c.username).includes(needle) || fold(c.displayName).includes(needle))).slice(0, 5)
    : []

  const detect = ({ value: typed, selectionStart }) => {
    const found = /(^|\s)@([\p{L}\d._]*)$/u.exec(typed.slice(0, selectionStart))
    setMention(found && { start: selectionStart - found[2].length, search: found[2] })
    setSelected(0)
  }
  const change = (e) => {
    onChange(e.target.value)
    detect(e.target)
  }
  // Curseur à la fin, et suggestions ouvertes si le texte finit par « @ ».
  const focusEnd = () => {
    const field = input.current
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
    detect(field)
  }
  useImperativeHandle(ref, () => ({ focus: focusEnd }))
  const pick = (character) => {
    const end = mention.start + mention.search.length
    onChange(`${value.slice(0, mention.start)}${character.username} ${value.slice(end)}`)
    setMention(null)
    input.current.focus()
  }
  const keyDown = (e) => {
    if (!matches.length) return
    if (e.key === 'ArrowDown') setSelected((selected + 1) % matches.length)
    else if (e.key === 'ArrowUp') setSelected((selected + matches.length - 1) % matches.length)
    else if (e.key === 'Enter' || e.key === 'Tab') pick(matches[selected])
    else if (e.key === 'Escape') setMention(null)
    else return
    e.preventDefault()
  }

  const Field = multiline ? 'textarea' : 'input'
  return (
    <div className="mention">
      <Field
        ref={input} value={value} onChange={change} onKeyDown={keyDown} aria-label={label} autoComplete="off"
        onBlur={() => setMention(null)} {...props}
      />
      {matches.length > 0 && (
        <ul className="suggestions">
          {matches.map((c, i) => (
            <li key={c.id}>
              <button
                type="button" tabIndex={-1} className={i === selected ? 'on' : ''}
                onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}
              >
                <Avatar character={c} size={28} /><strong>{c.username}</strong><span className="muted">{c.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
