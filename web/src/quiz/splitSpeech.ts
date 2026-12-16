// Cuts text into pieces the speech model accepts, breaking between words.
const MAX_CHARS = 200

export function splitSpeech(text: string): string[] {
  const parts: string[] = []
  let part = ''
  for (const word of text.trim().split(/\s+/)) {
    if (part && part.length + 1 + word.length > MAX_CHARS) {
      parts.push(part)
      part = word
    } else {
      part = part ? `${part} ${word}` : word
    }
  }
  if (part) parts.push(part)
  return parts
}
