// Copie de src/username.js : Vercel ne voit que le dossier bot. À modifier des deux côtés.

// Pseudos : majuscules et accents s'affichent, mais ne distinguent pas deux
// personnages. « Élise » et « elise » ont la même clé, celle de usernames/{clé}.
// Les lettres admises sont aussi dans usernameKey(), dans firestore.rules.
const ACCENTS = {
  a: 'àáâãäåāăą', c: 'çćĉċč', d: 'ď', e: 'èéêëēĕėęě', g: 'ĝğġģ', h: 'ĥ', i: 'ìíîïĩīĭį', j: 'ĵ', k: 'ķ', l: 'ĺļľ',
  n: 'ñńņň', o: 'òóôõöōŏő', r: 'ŕŗř', s: 'śŝşšș', t: 'ţťț', u: 'ùúûüũūŭůűų', w: 'ŵ', y: 'ýÿŷ', z: 'źżž', ae: 'æ', oe: 'œ',
}
const PLAIN = new Map(Object.entries(ACCENTS).flatMap(([plain, letters]) => [...letters].map((letter) => [letter, plain])))

// Sert aussi à chercher sans tenir compte des accents ni des majuscules.
export const fold = (text) => [...text.normalize('NFC').toLowerCase()].map((letter) => PLAIN.get(letter) ?? letter).join('')

export const isUsername = (name) => [...name].length <= 30 && /^[a-z0-9._]+$/.test(fold(name))

// Une mention ne prend pas le point qui finit la phrase.
export const MENTION = /@([\p{L}\d._]*[\p{L}\d_])/gu
