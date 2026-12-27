import { cert, initializeApp } from 'firebase-admin/app'
import { initializeFirestore } from 'firebase-admin/firestore'

// La clé du compte de service contourne firestore.rules : chaque fonction de
// insta.js doit donc vérifier elle-même les droits.
export const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST)

const key = emulated ? null : JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
export const projectId = emulated ? 'demo-instagram' : key.project_id

const app = initializeApp({ projectId, ...(key && { credential: cert(key) }) })
// REST démarre bien plus vite que gRPC sur une fonction froide.
export const db = initializeFirestore(app, { preferRest: !emulated })
