import { cert, initializeApp } from 'firebase-admin/app'
import { initializeFirestore } from 'firebase-admin/firestore'

// La clé du compte de service contourne firestore.rules : chaque fonction de
// insta.js doit donc vérifier elle-même les droits.
const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST)

function credentials() {
  if (emulated) return { projectId: 'demo-instagram' }
  const key = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
  return { credential: cert(key), projectId: key.project_id }
}

export const app = initializeApp(credentials())
// REST démarre bien plus vite que gRPC sur une fonction froide.
export const db = initializeFirestore(app, { preferRest: !emulated })
