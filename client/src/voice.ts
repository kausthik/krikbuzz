// The Web Speech API is missing from TypeScript's DOM types, so this lists only what we use
interface Recognition {
  lang: string
  onresult: ((event: { results: { transcript: string }[][] }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  abort(): void
}
type RecognitionClass = new () => Recognition

const scope = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass }
const RecognitionImpl = scope.SpeechRecognition ?? scope.webkitSpeechRecognition

export const voiceSupported = !!RecognitionImpl

const ERRORS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked. Allow it for this site in your browser settings.',
  'service-not-allowed': 'Voice input is turned off in this browser.',
  'audio-capture': 'No microphone was found.',
  'no-speech': 'I did not hear anything. Please try again.',
  network: 'Voice input needs a connection. Please type your question.',
}

/** Listens for one question. Resolves with null when cancelled. */
export function listen(signal: AbortSignal): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const recognition = new RecognitionImpl!()
    recognition.lang = 'en-IN'
    recognition.onresult = (event) => resolve(event.results[0][0].transcript)
    recognition.onerror = ({ error }) =>
      error === 'aborted' ? resolve(null) : reject(new Error(ERRORS[error] ?? 'Voice input failed. Please type your question.'))
    recognition.onend = () => resolve(null) // no effect if a result already arrived
    signal.addEventListener('abort', () => recognition.abort())
    recognition.start()
  })
}

export function speak(text: string) {
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  const speech = new SpeechSynthesisUtterance(text)
  speech.lang = 'en-IN'
  speechSynthesis.speak(speech)
}
