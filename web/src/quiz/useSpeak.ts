import { useCallback, useEffect, useRef, useState } from 'react'
import { apiPostSpeech } from '@/lib/api'
import { splitSpeech } from './splitSpeech'
import { useSpeechStatus } from './useSpeech'

// Reads text aloud, to ask questions and to dictate the writing test.
//   1. Groq's voice via our API, when the server has a key.
//   2. The browser's built-in voices when Groq is off or fails.
//   3. Neither: `supported` is false so the UI can hide the button.

// Higher is better. Prefers US English, then natural-sounding or network voices,
// and avoids the robotic espeak voices some Linux systems fall back to.
function scoreVoice(v: SpeechSynthesisVoice): number {
  let score = 0
  if (v.lang === 'en-US' || v.lang === 'en_US') score += 10
  else if (v.lang.toLowerCase().startsWith('en')) score += 5
  else return -100 // not English
  if (/natural|neural|online/i.test(v.name)) score += 8
  if (/google/i.test(v.name)) score += 6
  if (/samantha|alex|aria|jenny|zira|ava|allison/i.test(v.name)) score += 3
  if (!v.localService) score += 2
  if (/espeak|mbrola/i.test(v.name)) score -= 10
  return score
}

export function pickBestVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  let best: SpeechSynthesisVoice | null = null
  let bestScore = -Infinity
  for (const v of voices) {
    const s = scoreVoice(v)
    if (s > bestScore) {
      best = v
      bestScore = s
    }
  }
  return bestScore > 0 ? best : null
}

export function useSpeak() {
  const { data: status } = useSpeechStatus()
  const cloud = status?.transcription === true // one Groq key covers both directions
  const browserVoice = typeof window !== 'undefined' && 'speechSynthesis' in window
  const supported = cloud || browserVoice
  const [speaking, setSpeaking] = useState(false)
  const voice = useRef<SpeechSynthesisVoice | null>(null)
  const player = useRef<HTMLAudioElement | null>(null)
  // Goes up on every speak and stop, so audio that arrives late is ignored.
  const turn = useRef(0)

  // Browsers load their voice list after the page starts, so listen for it.
  useEffect(() => {
    if (!browserVoice) return
    const synth = window.speechSynthesis
    const load = () => {
      voice.current = pickBestVoice(synth.getVoices())
    }
    load()
    synth.addEventListener('voiceschanged', load)
    return () => synth.removeEventListener('voiceschanged', load)
  }, [browserVoice])

  const silence = useCallback(() => {
    turn.current += 1
    player.current?.pause()
    player.current = null
    if (browserVoice) window.speechSynthesis.cancel()
  }, [browserVoice])

  const stop = useCallback(() => {
    silence()
    setSpeaking(false)
  }, [silence])

  const speakWithBrowser = useCallback(
    (text: string, rate: number) => {
      if (!browserVoice) {
        setSpeaking(false)
        return
      }
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'en-US'
      if (voice.current) utterance.voice = voice.current
      utterance.rate = rate
      utterance.onend = () => setSpeaking(false)
      utterance.onerror = () => setSpeaking(false)
      window.speechSynthesis.speak(utterance)
    },
    [browserVoice],
  )

  // Plays one clip to the end. Resolves early if stop() pauses it.
  const play = useCallback(async (clip: Blob, rate: number) => {
    const url = URL.createObjectURL(clip)
    const audio = new Audio(url)
    audio.playbackRate = rate
    player.current = audio
    try {
      await new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve()
        audio.onpause = () => resolve()
        audio.onerror = () => reject(new Error('Could not play the audio'))
        audio.play().catch(reject)
      })
    } finally {
      URL.revokeObjectURL(url)
    }
  }, [])

  const speak = useCallback(
    (text: string, rate = 0.9) => {
      if (!supported) return
      silence()
      setSpeaking(true)
      if (!cloud) {
        speakWithBrowser(text, rate)
        return
      }
      const mine = turn.current
      void (async () => {
        const parts = splitSpeech(text)
        for (let i = 0; i < parts.length; i++) {
          try {
            const clip = await apiPostSpeech(parts[i])
            if (mine !== turn.current) return
            await play(clip, rate)
          } catch {
            // Read whatever is left with the browser voice.
            if (mine === turn.current) speakWithBrowser(parts.slice(i).join(' '), rate)
            return
          }
          if (mine !== turn.current) return
        }
        setSpeaking(false)
      })()
    },
    [supported, cloud, silence, speakWithBrowser, play],
  )

  // Stop talking when the component goes away.
  useEffect(() => silence, [silence])

  return { supported, speaking, speak, stop }
}
