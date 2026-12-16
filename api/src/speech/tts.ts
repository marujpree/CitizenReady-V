// Turns one short piece of text into speech with Groq's Orpheus model.
// The key stays on the server. Docs: https://console.groq.com/docs/text-to-speech/orpheus
// The Groq org admin must accept the model's terms once in the console.
const GROQ_URL = 'https://api.groq.com/openai/v1/audio/speech'
const MODEL = 'canopylabs/orpheus-v1-english'
const VOICE = 'hannah' // also: autumn, diana, austin, daniel, troy

// The model's limit per request. The web app splits longer text.
export const MAX_SPEECH_CHARS = 200

// Questions and sentences repeat for every user, so keep recent clips to save quota.
const MAX_CACHED = 200
const cache = new Map<string, Buffer>()

export class SpeechError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}

// Returns WAV audio of the text, from the cache when we have it.
export async function synthesize(text: string, apiKey: string): Promise<Buffer> {
  const cached = cache.get(text)
  if (cached) return cached

  let res: Response
  try {
    res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, voice: VOICE, input: text, response_format: 'wav' }),
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new SpeechError('The speech service did not respond', 502)
  }

  if (!res.ok) {
    // The body says why (terms not accepted, quota used up), which the developer needs.
    console.error('Groq speech failed:', res.status, await res.text().catch(() => ''))
    if (res.status === 429) throw new SpeechError('The speech service is busy', 429)
    throw new SpeechError('The speech service failed', 502)
  }

  const audio = Buffer.from(await res.arrayBuffer())
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!)
  cache.set(text, audio)
  return audio
}
