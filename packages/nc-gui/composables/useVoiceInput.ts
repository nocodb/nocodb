import type { Ref } from 'vue'

/**
 * Voice input for composers: dictation into the given text ref, streamed in as
 * you speak and appended after whatever was already typed. Uses ElevenLabs when
 * the server has a key, else (or if it can't start) the browser's Web Speech
 * API. With neither, isSupported is false and the mic button hides.
 *
 * `level` is a live 0–1 mic amplitude (Web Audio analyser on a parallel
 * getUserMedia stream) that drives the recording waveform; the meter is itself
 * progressive enhancement — dictation still works if it fails.
 */
export function useVoiceInput(input: Ref<string>) {
  const { t } = useI18n()

  const speech = useSpeechRecognition({
    lang: typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US',
    interimResults: true,
    continuous: true,
  })

  // Once ElevenLabs fails, later recordings go straight to the browser.
  const isScribeDown = ref(false)

  const scribe = useScribeRecognition({
    onDropped: (isUnavailable) => {
      if (isUnavailable) isScribeDown.value = true
      if (isUnavailable && !speech.isSupported.value) message.error(t('msg.error.voiceInputUnavailable'))
      else message.info(t('msg.info.voiceInputStopped'))
    },
  })

  const useScribe = computed(() => scribe.isSupported.value && !(isScribeDown.value && speech.isSupported.value))

  const isSupported = computed(() => useScribe.value || speech.isSupported.value)

  const isListening = computed(() => scribe.isListening.value || speech.isListening.value)

  const transcript = computed(() => (scribe.isListening.value ? scribe.result.value : speech.result.value))

  // Text present when dictation started — the live transcript appends to it.
  const base = ref('')

  const level = ref(0)

  let applyingTranscript = false

  let audioCtx: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let mediaStream: MediaStream | null = null
  let rafId: number | null = null
  let meterGen = 0

  /** Open the mic; stopMeter() closes it. Rejects if it was stopped while the browser asked for permission. */
  async function openMic() {
    const gen = ++meterGen
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    if (gen !== meterGen) {
      stream.getTracks().forEach((track) => track.stop())
      throw new Error('Recording was stopped')
    }
    mediaStream = stream
    runMeter(stream, gen)
    return stream
  }

  function runMeter(stream: MediaStream, gen: number) {
    try {
      audioCtx = new AudioContext()
      const source = audioCtx.createMediaStreamSource(stream)
      analyser = audioCtx.createAnalyser()
      analyser.fftSize = 256
      source.connect(analyser)
      // Time-domain reads want fftSize samples; frequencyBinCount is half that.
      const data = new Uint8Array(analyser.fftSize)
      const tick = () => {
        if (!analyser || gen !== meterGen) return
        analyser.getByteTimeDomainData(data)
        let sum = 0
        for (let i = 0; i < data.length; i++) {
          const d = (data[i] - 128) / 128
          sum += d * d
        }
        level.value = Math.min(1, Math.sqrt(sum / data.length) * 6)
        rafId = requestAnimationFrame(tick)
      }
      tick()
    } catch {
      // Meter unavailable (no AudioContext) — dictation still works.
    }
  }

  function stopMeter() {
    meterGen++
    if (rafId !== null) cancelAnimationFrame(rafId)
    rafId = null
    analyser = null
    mediaStream?.getTracks().forEach((track) => track.stop())
    mediaStream = null
    audioCtx?.close().catch(() => {})
    audioCtx = null
    level.value = 0
  }

  function endRecognition() {
    scribe.abort()
    speech.stop()
    stopMeter()
  }

  watch(transcript, (text) => {
    if (!isListening.value || !text) return
    applyingTranscript = true
    input.value = base.value ? `${base.value} ${text}` : text
    nextTick(() => {
      applyingTranscript = false
    })
  })

  // The composer cleared externally (message sent) while dictating — stop so
  // the session's transcript doesn't re-insert into the emptied input.
  watch(input, (v) => {
    if (!v && isListening.value && !applyingTranscript) {
      endRecognition()
      base.value = ''
      speech.result.value = ''
    }
  })

  // Recognition can end on its own (silence, timeout, error) — release the mic with it.
  watch(isListening, (listening) => {
    if (!listening) stopMeter()
  })

  watch(speech.error, (e) => {
    if ((e as SpeechRecognitionErrorEvent | undefined)?.error === 'not-allowed') {
      message.error(t('msg.error.micAccessDenied'))
    }
  })

  function startBrowser() {
    speech.result.value = ''
    speech.start()
    openMic().catch(() => {})
  }

  async function startScribe() {
    try {
      await scribe.start(openMic)
    } catch (e) {
      if ((e as Error)?.name === 'NotAllowedError') {
        message.error(t('msg.error.micAccessDenied'))
        return
      }

      isScribeDown.value = true
      stopMeter()
      if (speech.isSupported.value) startBrowser()
      else message.error(t('msg.error.voiceInputUnavailable'))
    }
  }

  function toggle() {
    if (!isSupported.value) return
    if (isListening.value) {
      accept()
      return
    }
    base.value = input.value.trim()
    if (useScribe.value) startScribe()
    else startBrowser()
  }

  /** Keep the dictated text and end the recording. Await it before reading the text: the last words can arrive late. */
  async function accept() {
    if (scribe.isListening.value) await scribe.stop()
    else speech.stop()
    stopMeter()
  }

  /** Discard the dictated text — the input reverts to what it held before recording. */
  function cancel() {
    if (!isListening.value) {
      stopMeter()
      return
    }
    endRecognition()
    applyingTranscript = true
    input.value = base.value
    nextTick(() => {
      applyingTranscript = false
    })
    speech.result.value = ''
  }

  /** End recognition and free the mic now, keeping what was dictated. For a composer that hides without unmounting. */
  function release() {
    // Abort directly: on scope dispose the watchers are stopped, so speech.stop() would only flip a ref.
    speech.recognition?.abort()
    scribe.abort()
    stopMeter()
  }

  tryOnScopeDispose(release)

  return {
    isSupported,
    isListening,
    level,
    toggle,
    accept,
    cancel,
    release,
  }
}
