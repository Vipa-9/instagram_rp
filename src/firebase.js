import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, inMemoryPersistence, initializeAuth } from 'firebase/auth'
import {
  CACHE_SIZE_UNLIMITED, clearIndexedDbPersistence, connectFirestoreEmulator, initializeFirestore,
  persistentLocalCache, persistentMultipleTabManager,
} from 'firebase/firestore'
import { firebaseConfig } from './firebase-config'

// VITE_EMULATOR=1 npm run dev : travaille sur l'émulateur Firebase local.
export const emulated = Boolean(import.meta.env.VITE_EMULATOR)
const config = emulated ? { apiKey: 'demo', projectId: 'demo-instagram' } : firebaseConfig

export const isConfigured = Boolean(config.apiKey && config.projectId)

const app = isConfigured ? initializeApp(config) : null
export const auth = app && getAuth(app)

// Le cache local évite de relire (et de repayer en quota) ce qui n'a pas changé. Sans
// limite de taille : characters.js compte sur les persos qui y sont gardés.
export const db = app && initializeFirestore(app, {
  localCache: persistentLocalCache({ cacheSizeBytes: CACHE_SIZE_UNLIMITED, tabManager: persistentMultipleTabManager() }),
})

if (app && emulated) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
}

// Seconde connexion, en mémoire : créer un compte joueur ne déconnecte pas l'admin.
let secondary
export function accountCreationAuth() {
  if (!secondary) {
    secondary = initializeAuth(initializeApp(config, 'creation'), { persistence: inMemoryPersistence })
    if (emulated) connectAuthEmulator(secondary, 'http://127.0.0.1:9099', { disableWarnings: true })
  }
  return secondary
}

// À la déconnexion, la page se recharge puis efface les contenus privés gardés
// sur l'appareil, avant que Firestore ne démarre.
const WIPE = 'effacer-cache'
export const wipeOnReload = () => sessionStorage.setItem(WIPE, '1')
export async function wipeIfAsked() {
  if (!db || !sessionStorage.getItem(WIPE)) return
  sessionStorage.removeItem(WIPE)
  await clearIndexedDbPersistence(db).catch(console.error)
}
