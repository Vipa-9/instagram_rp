import { useState } from 'react'
import { useRoute } from './router'
import { useSession } from './session-context'
import { AccountPage, LoginPage } from './components/Account'
import { ActivityPage } from './components/Activity'
import { AdminPage } from './components/Admin'
import { CharacterForm } from './components/CharacterForm'
import { Create } from './components/Create'
import { Explore } from './components/Explore'
import { Home } from './components/Home'
import { Navigation, Switcher } from './components/Navigation'
import { PostPage } from './components/PostPage'
import { ArchivePage, ProfilePage } from './components/Profile'
import { StoryViewer } from './components/Stories'

export function App() {
  const { route, background } = useRoute()
  const session = useSession()
  // Fenêtre ouverte : { type: 'create' | 'switch' | 'character' | 'stories', ... }
  const [dialog, setDialog] = useState(null)
  const close = () => setDialog(null)
  const openStories = (groups, index) => setDialog({ type: 'stories', groups, index })

  if (!session.ready) return <div className="splash"><span className="wordmark">Instagram RP</span></div>

  const shown = background || route
  // Changer de perso recharge la page affichée avec ses propres droits.
  const key = `${session.me?.id}/${shown.page === 'p' ? 'p' : shown.key}`
  const pages = {
    accueil: () => <Home key={key} openStories={openStories} />,
    explorer: () => <Explore key={key} />,
    activite: () => <ActivityPage key={key} openStories={openStories} />,
    connexion: () => <LoginPage />,
    compte: () => <AccountPage />,
    admin: () => <AdminPage />,
    archives: () => <ArchivePage key={key} openStories={openStories} />,
    u: () => <ProfilePage key={key} username={shown.args[0]} openStories={openStories} openDialog={setDialog} />,
    p: () => <PostPage key={shown.key} cid={shown.args[0]} pid={shown.args[1]} />,
  }

  return (
    <div className="layout">
      <Navigation route={shown} openDialog={setDialog} />
      <main className="content">{(pages[shown.page] || pages.accueil)()}</main>
      {background && <PostPage key={route.key} cid={route.args[0]} pid={route.args[1]} overlay />}
      {dialog?.type === 'create' && <Create close={close} />}
      {dialog?.type === 'switch' && <Switcher close={close} openDialog={setDialog} />}
      {dialog?.type === 'character' && <CharacterForm character={dialog.character} close={close} />}
      {dialog?.type === 'stories' && <StoryViewer groups={dialog.groups} start={dialog.index} close={close} />}
    </div>
  )
}
