const SAMPLE_RATE = 16000

const CONNECT_TIMEOUT_MS = 5000

/** How long Done waits for the last words to come back. */
const SETTLE_TIMEOUT_MS = 1500

/**
 * How long after a commit to wait for another. The first one after Done can be
 * for an earlier pause, with the last words still to come.
 */
const LAST_COMMIT_QUIET_MS = 400

const FLUSH_TIMEOUT_MS = 200

/** ElevenLabs errors that a new session would hit again. */
const ACCOUNT_ERRORS = new Set(['auth_error', 'quota_exceeded', 'unaccepted_terms'])

// Averages the mic down to 16 kHz PCM, posted 100 ms at a time. Any message to
// it posts what is left, then null, and ends the capture.
const CAPTURE_WORKLET = `
registerProcessor('nc-pcm-capture', class extends AudioWorkletProcessor {
  constructor() {
    super()
    this.step = sampleRate / ${SAMPLE_RATE}
    this.chunk = new Int16Array(${SAMPLE_RATE / 10})
    this.length = this.position = this.sum = this.count = 0
    this.port.onmessage = () => {
      this.ended = true
      if (this.length) this.port.postMessage(this.chunk.slice(0, this.length))
      this.port.postMessage(null)
    }
  }

  process([[channel]]) {
    if (this.ended) return false
    for (const sample of channel || []) {
      this.sum += sample
      this.count++
      if (++this.position < this.step) continue

      this.position -= this.step
      this.chunk[this.length++] = Math.max(-1, Math.min(1, this.sum / this.count)) * 32767
      this.sum = this.count = 0

      if (this.length === this.chunk.length) {
        this.port.postMessage(this.chunk.slice())
        this.length = 0
      }
    }
    return true
  }
})`

/** Scripts written without spaces between words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}][\p{P}]*$/u

interface ScribeSession {
  context?: AudioContext
  node?: AudioWorkletNode
  socket?: WebSocket
  /** Speech heard before the socket opened. */
  pending: Int16Array[]
  committed: string
  /** Why ElevenLabs is about to close the connection, e.g. `quota_exceeded`. */
  failure?: string
  ready?: Promise<void>
  finished?: Promise<void>
  onFlushed?: () => void
  onText?: (isCommitted: boolean) => void
  onSettled?: () => void
}

function joinSegments(before: string, after: string) {
  return before && after && !UNSPACED.test(before) ? `${before} ${after}` : before + after
}

function sendAudio(socket: WebSocket, audio?: Int16Array) {
  socket.send(
    JSON.stringify({
      message_type: 'input_audio_chunk',
      audio_base_64: audio ? btoa(String.fromCharCode(...new Uint8Array(audio.buffer))) : '',
      sample_rate: SAMPLE_RATE,
      commit: !audio,
    }),
  )
}

/**
 * Speech recognition through ElevenLabs Scribe, which detects the language
 * itself. The browser connects directly, with a URL the backend issues for one
 * session. `onDropped` runs when a recording ends without being stopped, and is
 * told whether a new session would fail the same way.
 */
export function useScribeRecognition({ onDropped }: { onDropped?: (isUnavailable: boolean) => void } = {}) {
  const { $api } = useNuxtApp()

  const { appInfo } = useGlobal()

  const isSupported = computed(
    () => !!appInfo.value.voiceInputEnabled && !!navigator.mediaDevices && typeof AudioWorkletNode !== 'undefined',
  )

  const isListening = ref(false)

  const result = ref('')

  let session: ScribeSession | null = null

  function closeCapture(own: ScribeSession) {
    own.context?.close().catch(() => {})
    own.context = undefined
    own.node = undefined
  }

  /** Get the audio the worklet still holds, so the end of the last word isn't cut. */
  function flushCapture(own: ScribeSession) {
    const { node } = own
    if (!node) return
    return new Promise<void>((resolve) => {
      own.onFlushed = resolve
      setTimeout(resolve, FLUSH_TIMEOUT_MS)
      node.port.postMessage('flush')
    })
  }

  /** Stop now and drop anything still on its way. */
  function abort() {
    const own = session
    session = null
    isListening.value = false
    if (!own) return

    closeCapture(own)
    own.socket?.close()
    own.onSettled?.()
  }

  async function capture(own: ScribeSession, stream: MediaStream) {
    const context = (own.context = new AudioContext())
    const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: 'text/javascript' }))
    try {
      await context.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    if (own.context !== context) return

    const node = (own.node = new AudioWorkletNode(context, 'nc-pcm-capture'))
    node.port.onmessage = ({ data }: MessageEvent<Int16Array | null>) => {
      if (!data) own.onFlushed?.()
      else if (own.socket) sendAudio(own.socket, data)
      else own.pending.push(data)
    }
    context.createMediaStreamSource(stream).connect(node)
    // Unconnected nodes are not guaranteed to run; this one outputs silence.
    node.connect(context.destination)
    await context.resume()
  }

  function connect(own: ScribeSession, url: string) {
    return new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url)
      const timer = setTimeout(() => socket.close(), CONNECT_TIMEOUT_MS)

      socket.onmessage = ({ data }) => {
        const event = JSON.parse(data) as { message_type: string; text?: string }

        if (event.message_type === 'session_started') {
          clearTimeout(timer)
          own.pending.splice(0).forEach((audio) => sendAudio(socket, audio))
          own.socket = socket
          resolve()
          return
        }

        if (session !== own) return

        if (event.message_type === 'partial_transcript') {
          result.value = joinSegments(own.committed, event.text?.trim() ?? '')
          own.onText?.(false)
        } else if (event.message_type === 'committed_transcript') {
          own.committed = joinSegments(own.committed, event.text?.trim() ?? '')
          result.value = own.committed
          own.onText?.(true)
        } else if (event.message_type !== 'warning') {
          // With the options we ask for, everything else is an error; a close follows.
          own.failure = event.message_type
        }
      }

      socket.onclose = ({ code }) => {
        clearTimeout(timer)
        const reason = `Voice recognition disconnected: ${own.failure ?? `code ${code}`}`
        reject(new Error(reason))
        own.onSettled?.()
        if (session !== own) return

        if (own.failure || !own.finished) console.error(reason)
        if (own.socket && !own.finished) {
          abort()
          onDropped?.(!!own.failure && ACCOUNT_ERRORS.has(own.failure))
        }
      }
    })
  }

  /** Rejects when recognition can't start, unless it was stopped meanwhile. */
  async function start(openMic: () => Promise<MediaStream>) {
    abort()
    const own: ScribeSession = { pending: [], committed: '' }
    session = own
    result.value = ''
    isListening.value = true

    own.ready = (async () => {
      const stream = await openMic()
      if (session !== own) return

      const [{ data }] = await Promise.all([
        $api.instance.post<{ url: string }>('/api/v2/meta/voice-session', {}, { timeout: CONNECT_TIMEOUT_MS }),
        capture(own, stream),
      ])
      if (session === own) await connect(own, data.url)
      if (session !== own) own.socket?.close()
    })()

    try {
      await own.ready
    } catch (e) {
      if (session !== own || own.finished) return
      abort()
      throw e
    }
  }

  async function finish(own: ScribeSession) {
    // Done can come before the connection does; what was said is still waiting to be sent.
    await own.ready?.catch(() => {})
    await flushCapture(own)
    closeCapture(own)

    if (session === own && own.socket?.readyState === WebSocket.OPEN) {
      const socket = own.socket
      await new Promise<void>((resolve) => {
        let quiet: ReturnType<typeof setTimeout> | undefined
        own.onSettled = resolve
        own.onText = (isCommitted) => {
          clearTimeout(quiet)
          if (isCommitted) quiet = setTimeout(resolve, LAST_COMMIT_QUIET_MS)
        }
        setTimeout(resolve, SETTLE_TIMEOUT_MS)
        sendAudio(socket)
      })
      // Let the last words reach the input while this still counts as listening.
      await nextTick()
    }

    if (session === own) abort()
  }

  /** Stop, resolving once the last words are in `result`. */
  async function stop() {
    const own = session
    if (!own) return
    own.finished ??= finish(own)
    await own.finished
  }

  return { isSupported, isListening, result, start, stop, abort }
}
