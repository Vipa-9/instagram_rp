import { createPublicKey, verify } from 'node:crypto'

const API = process.env.DISCORD_API_BASE || 'https://discord.com/api/v10'
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export function verifySignature(body, signature, timestamp) {
  const key = process.env.DISCORD_PUBLIC_KEY
  if (!/^[0-9a-f]{64}$/i.test(key ?? '') || !timestamp || !/^[0-9a-f]{128}$/i.test(signature ?? '')) return false
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(key, 'hex')])
  const publicKey = createPublicKey({ key: der, format: 'der', type: 'spki' })
  return verify(null, Buffer.from(timestamp + body), publicKey, Buffer.from(signature, 'hex'))
}

export async function api(method, path, body, auth = true) {
  for (let tries = 0; ; tries++) {
    const response = await fetch(API + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'DiscordBot (https://discord.com, 1.0)',
        ...(auth && { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    })
    if (response.status === 429 && tries < 6) {
      const wait = Number(response.headers.get('retry-after')) || 1
      if (wait <= 30) {
        await sleep(wait * 1000)
        continue
      }
    }
    if (!response.ok) {
      // Le chemin peut contenir un jeton d'interaction : on ne le journalise pas.
      const text = await response.text()
      const error = new Error(`Discord ${method} ${response.status} : ${text.slice(0, 300)}`)
      error.status = response.status
      error.code = Number(/"code": ?(\d+)/.exec(text)?.[1]) // code propre à Discord
      throw error
    }
    return response.status === 204 ? null : response.json()
  }
}
