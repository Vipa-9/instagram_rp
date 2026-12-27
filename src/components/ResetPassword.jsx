import { useState } from 'react'
import { newPassword, resetPassword } from '../data'
import { useSession } from '../session-context'
import { Modal } from './ui'

export function ResetPassword({ player, close }) {
  const { attempt, say } = useSession()
  const [password, setPassword] = useState(newPassword)
  const [state, setState] = useState('form') // 'form' | 'busy' | 'done'

  const reset = async (e) => {
    e.preventDefault()
    setState('busy')
    setState(await attempt(() => resetPassword(player, password)) ? 'done' : 'form')
  }
  const copy = () => navigator.clipboard.writeText(`Identifiant : ${player.login}\nMot de passe provisoire : ${password}`)
    .then(() => say('Copié.'), () => say('Copie impossible : sélectionne le texte.'))

  return (
    <Modal title={`Mot de passe de ${player.login}`} close={() => state !== 'busy' && close()}>
      {state === 'done' ? (
        <div className="form">
          <p>C'est fait. Transmets ceci au joueur, ce ne sera plus affiché :</p>
          <p>Identifiant : <strong>{player.login}</strong><br />Mot de passe provisoire : <strong>{password}</strong></p>
          <p className="muted">Il pourra le changer dans Compte.</p>
          <button type="button" className="primary" onClick={copy}>Copier</button>
        </div>
      ) : (
        <form className="form" onSubmit={reset}>
          <p>L'ancien mot de passe ne marchera plus. L'identifiant, les personnages et leur contenu ne changent pas.</p>
          <label>Mot de passe provisoire
            <input required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoCapitalize="none" autoComplete="off" spellCheck={false} />
          </label>
          <button className="primary" disabled={state === 'busy'}>{state === 'busy' ? 'Réinitialisation…' : 'Réinitialiser'}</button>
        </form>
      )}
    </Modal>
  )
}
