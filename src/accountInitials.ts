/**
 * One or two letters for an account, shown in the toolbar in place of its name.
 * "Ada Lovelace" is "AL", "ada@example.com" is "A", and an empty label is "?".
 */
export function accountInitials(label: string): string {
  const trimmed = label.trim()
  const name = trimmed.includes('@') ? (trimmed.split('@')[0] ?? '') : trimmed
  const words = name.split(/[\s._-]+/).filter((word) => /\p{L}|\p{N}/u.test(word))
  if (trimmed.includes('@')) return firstLetter(words[0] ?? name)
  if (words.length === 0) return '?'
  if (words.length === 1) return firstLetter(words[0] ?? '')
  return firstLetter(words[0] ?? '') + firstLetter(words[words.length - 1] ?? '')
}

function firstLetter(word: string): string {
  const letter = [...word].find((char) => /\p{L}|\p{N}/u.test(char))
  return letter ? letter.toLocaleUpperCase() : '?'
}

/**
 * The avatar's fill, generated from the account's name: the same name gets the same hue on every page
 * and device. Lightness and chroma are fixed, so white initials stay above 4.5:1 on any hue.
 */
export function accountColor(label: string): string {
  let hash = 0x811c9dc5
  for (const char of label.trim().toLowerCase()) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193)
  }
  return `oklch(0.52 0.13 ${(hash >>> 0) % 360})`
}
