import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/grand-hotel/400.css'
import './styles.css'
import { App } from './App'
import { isConfigured, wipeIfAsked } from './firebase'
import { SessionProvider } from './session'

await wipeIfAsked()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isConfigured ? (
      <SessionProvider><App /></SessionProvider>
    ) : (
      <main className="notice">
        <h1 className="wordmark">Instagram RP</h1>
        <p>Firebase n'est pas encore configuré : remplis <code>src/firebase-config.js</code> (voir README.md).</p>
      </main>
    )}
  </StrictMode>,
)
