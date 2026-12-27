// Vérifie la connexion Firebase d'un joueur, comme décrit ici :
// https://firebase.google.com/docs/auth/admin/verify-id-tokens
// Pas de firebase-admin/auth : une de ses dépendances ne se charge pas sur Vercel.
import { UnsecuredJWT, createRemoteJWKSet, jwtVerify } from 'jose'
import { emulated, projectId } from './firebase.js'

const googleKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
)

// Renvoie l'uid du joueur, ou lève une erreur.
export async function verifyToken(token, project, keys = googleKeys) {
  const { payload } = await jwtVerify(token, keys, {
    algorithms: ['RS256'], audience: project, issuer: `https://securetoken.google.com/${project}`,
    requiredClaims: ['exp', 'iat', 'sub'],
  })
  if (!payload.sub) throw new Error('Connexion sans joueur')
  return payload.sub
}

// L'émulateur, réservé aux tests, ne signe pas ses connexions.
export const readUid = async (token) => (
  emulated ? UnsecuredJWT.decode(token).payload.sub : verifyToken(token, projectId))
