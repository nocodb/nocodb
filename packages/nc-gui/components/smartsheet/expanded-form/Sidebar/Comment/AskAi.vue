<script setup lang="ts">
import dayjs from 'dayjs'
import type { CommentAskAiSource, CommentTypeExtended } from '~/composables/useRowComments'
import { askAiAnswerPlainText, renderAskAiAnswer } from '~/utils/commentUtils'

const emits = defineEmits<{
  (e: 'cite', commentId: string): void
}>()

const { t } = useI18n()

const { copy } = useCopy()

const {
  comments,
  primaryKey,
  askAiPending,
  askAiAnswer: answer,
  askAiDraft: draft,
  askComments,
  stopAskComments,
  dismissAskAnswer,
} = useRowCommentsOrThrow()

const { firstName } = useCommentThreadListOrThrow()

const rootEl = ref<HTMLElement>()

const inputEl = ref<HTMLInputElement>()

/** The input and its suggestions: focus or a click anywhere else, in the box or not, closes them. */
const fieldEl = ref<HTMLElement>()

const bodyEl = ref<HTMLElement>()

const isFocused = ref(false)

/** Suggestions closed by Escape, Stop or Dismiss while focus stays in the box; a click on the input opens them again. */
const isSuggestionsDismissed = ref(false)

/** Read out by screen readers: set when a request starts and when its answer arrives, cleared otherwise (see the watch). */
const liveStatus = ref('')

const isExpanded = ref(false)

const isClamped = ref(false)

const suggestions = computed(() => [
  t('activity.commentAskAi.summarize'),
  t('activity.commentAskAi.decided'),
  t('activity.commentAskAi.nextSteps'),
])

const asking = computed(() => askAiPending.value?.question ?? null)

/**
 * The header shows on focus (as Airtable's does), and stays while there's a draft, a question or an answer: then the
 * field never moves under the pointer when it's pressed again. Any text counts, as for Send: spaces keep it too.
 */
const isOpen = computed(() => isFocused.value || !!draft.value || !!asking.value || !!answer.value)

const showSuggestions = computed(() => isFocused.value && !isSuggestionsDismissed.value && !asking.value && !draft.value.trim())

const commentById = computed(() => new Map(comments.value.map((c) => [c.id, c])))

/** A fixed date, not "time ago": a label that drifts would re-render the answer and could disagree with the list. */
function citeLabel(comment: CommentTypeExtended) {
  const at = parseStoredTime(comment.created_at)
  return `${firstName(comment)} · ${at.format(at.isSame(dayjs(), 'year') ? 'D MMM, HH:mm' : 'D MMM YYYY, HH:mm')}`
}

/** The answer's Markdown, with `[n]` turned into chips for the comments it cites. */
const answerHtml = computed(() => {
  if (!answer.value) return ''

  return renderAskAiAnswer(answer.value.text, answer.value.commentIds, (id) => {
    const comment = commentById.value.get(id)
    return comment ? citeLabel(comment) : undefined
  })
})

function open() {
  isFocused.value = true
}

function closeSuggestions() {
  isFocused.value = false
  isSuggestionsDismissed.value = false
}

/** After Stop, Dismiss, Escape on a suggestion or a failed request: focus the input, suggestions closed. */
function focusInput() {
  isSuggestionsDismissed.value = true
  nextTick(() => inputEl.value?.focus())
}

/** The box's own state; the request and the answer are the record's (useRowComments). */
function resetLocal() {
  liveStatus.value = ''
  closeSuggestions()
  isExpanded.value = false
}

function dismiss() {
  swallowRepeatClicks()
  dismissAskAnswer()
  resetLocal()
  focusInput()
}

function ask(question: string, source: CommentAskAiSource = 'typed') {
  question = question.trim()

  if (!question || !primaryKey.value) return

  swallowRepeatClicks()

  // The focused input or suggestion is about to be replaced by the asking row: keep focus on the box itself.
  const hadFocus = !!rootEl.value?.contains(document.activeElement)

  // Regenerate leaves what the user is typing in the input; a suggestion only shows while it is empty.
  if (source === 'typed') draft.value = ''
  closeSuggestions()
  askComments(question, source)
  if (hadFocus) nextTick(() => rootEl.value?.focus())
}

function stop() {
  swallowRepeatClicks()
  stopAskComments()
  // Also here, not only in the watch: Safari doesn't focus a clicked button, so the watch may not see focus in the box.
  focusInput()
}

function onKeydown(e: KeyboardEvent) {
  // Keys stay in the box; Escape reaches the record form only once the box has nothing to close.
  if (e.key !== 'Escape' || isFocused.value || draft.value) e.stopPropagation()

  if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    ask(draft.value)
  } else if (e.key === 'ArrowDown' && !draft.value.trim()) {
    isSuggestionsDismissed.value = false
    open()
  } else if (e.key === 'Escape') {
    draft.value = ''
    closeSuggestions()
    inputEl.value?.blur()
  }
}

// Focus moving out of the field (the input and its suggestions) closes them, as a click outside it does.
function onFocusOut(e: FocusEvent) {
  // Only focus moving to another element closes them: a focused control removed by the box itself leaves no target.
  const target = e.relatedTarget as Node | null
  // Elsewhere in the box counts too (its padding, Copy, a chip): the open menu would cover the answer.
  if (target && !fieldEl.value?.contains(target)) closeSuggestions()
}

// Escape on a suggestion closes them, instead of reaching the record form.
function onSuggestionKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  e.stopPropagation()
  focusInput()
}

function onBodyClick(e: MouseEvent) {
  const id = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-cite]')?.dataset.cite
  if (id) emits('cite', id)
}

async function copyAnswer() {
  if (!answer.value) return
  try {
    await copy(askAiAnswerPlainText(answerHtml.value))
    message.success(t('msg.info.copiedToClipboard'))
  } catch {
    message.error(t('msg.error.copyToClipboardError'))
  }
}

// A press on the field's padding or icon would focus the box root and close the suggestions: focus the input instead.
function onFieldMousedown(e: MouseEvent) {
  // Also when the input already has focus: a click elsewhere that moved no focus (a Safari button, a handle that
  // prevents mousedown) closed the suggestions without blurring it, so no focus event would reopen them.
  open()
  isSuggestionsDismissed.value = false
  if (e.target === inputEl.value) return
  e.preventDefault()
  inputEl.value?.focus()
}

function toggleExpanded() {
  // The body grows or shrinks under the pointer: a double-click's second click would land on a chip.
  swallowRepeatClicks()
  // The collapsed body can't scroll, so it must start at the top again.
  if (isExpanded.value && bodyEl.value) bodyEl.value.scrollTop = 0
  isExpanded.value = !isExpanded.value
}

function measureClamp() {
  const el = bodyEl.value
  isClamped.value = !!el && el.scrollHeight > el.clientHeight + 1
}

// Also catches clicks that move no focus (a button in Safari). A repeat click after an Ask AI control is dropped later
// on `window`, but this listener runs before that.
onClickOutside(fieldEl, (e) => {
  if (e.detail < 2) closeSuggestions()
})

watch(primaryKey, (pk, prev) => {
  if (prev && pk !== prev) resetLocal()
})

/**
 * Follows the record's request, whichever box started it (a feed switch remounts the box). Runs before the render
 * that removes the asking row, so focus on its Stop is still seen and kept in the box.
 */
watch([asking, answer], ([question, newAnswer], [prevQuestion, prevAnswer]) => {
  if (question) {
    liveStatus.value = t('activity.commentAskAi.reading')
    return
  }

  const isAnswered = !!newAnswer && newAnswer !== prevAnswer
  liveStatus.value = isAnswered ? t('activity.commentAskAi.answerReady') : ''
  if (isAnswered) isExpanded.value = false

  if (!prevQuestion || !rootEl.value?.contains(document.activeElement)) return
  if (isAnswered) nextTick(() => rootEl.value?.focus())
  else focusInput()
})

watch([answerHtml, isExpanded], () => nextTick(measureClamp))

// The clamp depends on the panel's width too.
useResizeObserver(bodyEl, measureClamp)
</script>

<template>
  <div
    ref="rootEl"
    tabindex="-1"
    class="nc-comment-ask-ai flex-none px-3 pt-2.5 pb-2 flex flex-col gap-2 outline-none"
    data-testid="nc-comment-ask-ai"
    @focusout="onFocusOut"
  >
    <span class="sr-only" aria-live="polite">{{ liveStatus }}</span>

    <div v-if="isOpen" class="flex items-center gap-2 px-0.5 text-captionXs leading-4">
      <span class="font-semibold text-nc-content-gray-subtle2 truncate">{{ $t('activity.commentAskAi.title') }}</span>
      <span class="flex-1" />
      <span class="flex-none text-nc-content-gray-muted">{{ $t('activity.commentAskAi.onlyVisibleToYou') }}</span>
    </div>

    <div
      v-if="asking"
      class="flex items-center gap-2.5 rounded-lg bg-nc-bg-purple-light px-3 py-2"
      data-testid="nc-comment-ask-ai-asking"
    >
      <GeneralLoader size="regular" class="flex-none !text-nc-content-purple-medium" />
      <div class="flex-1 min-w-0">
        <NcTooltip show-on-truncate-only class="truncate text-small font-semibold text-nc-content-purple-dark">
          <template #title>{{ asking }}</template>
          {{ asking }}
        </NcTooltip>
        <div class="truncate text-captionSm text-nc-content-gray-subtle">
          {{ $t('activity.commentAskAi.reading') }}
        </div>
      </div>
      <NcButton
        type="secondary"
        size="xsmall"
        class="flex-none !h-7 !px-2 !text-captionSm !font-semibold"
        data-testid="nc-comment-ask-ai-stop"
        @click="stop"
      >
        <template #icon>
          <GeneralIcon icon="ncStopCircle2" class="w-3.5 h-3.5" />
        </template>
        {{ $t('general.stop') }}
      </NcButton>
    </div>

    <div v-else ref="fieldEl" class="relative">
      <div
        class="nc-comment-ask-ai-input flex items-center gap-2 h-9 pl-2.5 pr-1 rounded-lg border-1 bg-nc-bg-default cursor-text transition-colors"
        :class="
          isFocused
            ? 'nc-ask-ai-focused border-nc-border-purple'
            : 'border-nc-border-gray-medium hover:border-nc-border-gray-dark'
        "
        @mousedown="onFieldMousedown"
      >
        <GeneralIcon icon="ncAutoAwesome" class="flex-none w-4 h-4 !text-nc-content-purple-medium" />
        <div class="relative flex-1 min-w-0 flex items-center self-stretch">
          <!-- Drawn here rather than as the input's placeholder: browsers clip a focused input's placeholder without "…". -->
          <span
            v-if="!draft"
            aria-hidden="true"
            class="absolute inset-0 flex items-center pointer-events-none text-small text-nc-content-gray-muted"
            data-testid="nc-comment-ask-ai-placeholder"
          >
            <span class="truncate">{{
              isOpen ? $t('activity.commentAskAi.placeholder') : $t('activity.commentAskAi.entry')
            }}</span>
          </span>
          <input
            ref="inputEl"
            v-model="draft"
            type="text"
            maxlength="500"
            class="nc-ask-ai-field relative w-full text-ellipsis bg-transparent text-small text-nc-content-gray"
            :aria-label="$t('activity.commentAskAi.title')"
            data-testid="nc-comment-ask-ai-input"
            @focus="open"
            @keydown="onKeydown"
          />
        </div>
        <NcButton
          v-if="draft"
          type="primary"
          theme="ai"
          size="xsmall"
          icon-only
          :disabled="!draft.trim()"
          :aria-label="$t('activity.commentAskAi.ask')"
          data-testid="nc-comment-ask-ai-send"
          @mousedown.prevent
          @click.stop="ask(draft)"
        >
          <template #icon>
            <GeneralIcon icon="arrowUp" class="w-3.5 h-3.5" />
          </template>
        </NcButton>
      </div>

      <div
        v-if="showSuggestions"
        class="nc-ask-ai-suggestions absolute z-20 top-10.5 inset-x-0 p-1 rounded-lg border-1 border-nc-border-gray-medium bg-nc-bg-elevated shadow-lg"
        data-testid="nc-comment-ask-ai-suggestions"
        @keydown="onSuggestionKeydown"
      >
        <button
          v-for="suggestion of suggestions"
          :key="suggestion"
          type="button"
          class="flex w-full items-center gap-2 h-8 px-2 rounded-md text-left text-small text-nc-content-gray hover:bg-nc-bg-gray-light cursor-pointer"
          @mousedown.prevent
          @click="ask(suggestion, 'suggestion')"
        >
          <GeneralIcon icon="ncAutoAwesome" class="flex-none w-3.5 h-3.5 !text-nc-content-purple-medium" />
          {{ suggestion }}
        </button>
      </div>
    </div>

    <div
      v-if="answer && !asking"
      class="rounded-lg border-1 border-nc-border-purple-medium bg-nc-bg-purple-light px-3 pt-2 pb-1.5"
      data-testid="nc-comment-ask-ai-answer"
    >
      <div class="flex items-center gap-1.5">
        <NcTooltip show-on-truncate-only class="flex-1 min-w-0 truncate text-captionSm font-semibold text-nc-content-purple-dark">
          <template #title>{{ answer.question }}</template>
          {{ answer.question }}
        </NcTooltip>
        <NcButton
          type="text"
          size="xxsmall"
          icon-only
          class="!text-nc-content-gray-muted"
          :aria-label="$t('general.dismiss')"
          data-testid="nc-comment-ask-ai-dismiss"
          @click="dismiss"
        >
          <template #icon>
            <GeneralIcon icon="close" class="w-3.5 h-3.5" />
          </template>
        </NcButton>
      </div>

      <div class="relative mt-1">
        <div
          ref="bodyEl"
          v-dompurify-html="answerHtml"
          class="nc-ask-ai-body nc-rich-text-content [overflow-wrap:anywhere] !text-small !leading-5 !text-nc-content-gray overflow-hidden"
          :class="isExpanded ? 'max-h-[min(200px,25vh)] !overflow-y-auto nc-scrollbar-thin' : 'max-h-[88px]'"
          @click="onBodyClick"
        ></div>
        <div v-if="!isExpanded && isClamped" class="nc-ask-ai-fade absolute inset-x-0 bottom-0 h-7 pointer-events-none" />
      </div>

      <div class="flex items-center gap-0.5 mt-1">
        <button
          v-if="isClamped || isExpanded"
          type="button"
          class="pr-1 text-captionSm font-semibold text-nc-content-brand hover:underline cursor-pointer"
          data-testid="nc-comment-ask-ai-more"
          @click="toggleExpanded"
        >
          {{ isExpanded ? $t('general.showLess') : $t('general.showMore') }}
        </button>
        <span class="flex-1 truncate text-captionSm text-nc-content-gray-muted">
          {{ $t('activity.commentAskAi.fromComments', { count: answer.count }, answer.count) }}
        </span>
        <NcTooltip :title="$t('general.copy')">
          <NcButton
            v-e="['c:comment:answer:copy']"
            type="text"
            size="xxsmall"
            icon-only
            class="!text-nc-content-gray-muted"
            :aria-label="$t('general.copy')"
            @click="copyAnswer"
          >
            <template #icon>
              <GeneralIcon icon="copy" class="w-3.5 h-3.5" />
            </template>
          </NcButton>
        </NcTooltip>
        <NcTooltip :title="$t('labels.regenerate')">
          <NcButton
            v-e="['c:comment:answer:regenerate']"
            type="text"
            size="xxsmall"
            icon-only
            class="!text-nc-content-gray-muted"
            :aria-label="$t('labels.regenerate')"
            data-testid="nc-comment-ask-ai-regenerate"
            @click="ask(answer!.question, 'regenerate')"
          >
            <template #icon>
              <GeneralIcon icon="refresh" class="w-3.5 h-3.5" />
            </template>
          </NcButton>
        </NcTooltip>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.nc-ask-ai-focused {
  // A soft ring in the border's colour; no ring token exists.
  box-shadow: 0 0 0 2px rgba(var(--rgb-color-purple-500), 0.18);
}

// Dark: the field matches the comment composers, and the menu gets the overlay shadow theme-overrides gives dropdowns.
[theme='dark'] .nc-comment-ask-ai-input {
  background-color: var(--nc-bg-input);
}

[theme='dark'] .nc-ask-ai-suggestions {
  box-shadow: 0 10px 28px -6px rgba(0, 0, 0, 0.7), 0 4px 10px -4px rgba(0, 0, 0, 0.5);
}

.nc-ask-ai-field {
  @apply border-0 outline-none p-0;
  box-shadow: none !important;
}

.nc-ask-ai-fade {
  background: linear-gradient(to bottom, rgba(var(--rgb-color-purple-50), 0), rgb(var(--rgb-color-purple-50)));
}

.nc-ask-ai-body {
  :deep(ul) {
    @apply !my-0 !pl-0 flex flex-col gap-1.5;
  }

  :deep(li) {
    @apply !ml-0;
  }

  // Bullets show no marker: each is a short line led by its tag, spaced as an item. Numbered steps keep the rich-text
  // numbers. Copy writes `- ` and `1.` either way, so pasted text stays a list.
  :deep(ul > li) {
    @apply !list-none !pl-0;

    &::before,
    &::marker {
      content: none;
    }
  }

  // Room for two-digit numbers, which sit in the padding and would be clipped by the body's overflow.
  :deep(ol) {
    @apply !pl-5;
  }

  :deep(ol > li + li) {
    @apply mt-1.5;
  }

  :deep(li > ul),
  :deep(li > ol) {
    @apply !mt-1.5;
  }

  :deep(li > ul) {
    @apply !pl-4;
  }

  :deep(p) {
    @apply !m-0;
  }

  // Paragraphs, lists and headings keep the item gap between them, so a lead-in sentence or a second list doesn't read as
  // part of the one before it.
  :deep(:is(p, ul, ol, h1, h2, h3, h4, h5, h6) + :is(p, ul, ol, h1, h2, h3, h4, h5, h6)) {
    @apply !mt-1.5;
  }

  :deep(.nc-ask-ai-tag) {
    @apply inline-block mr-1 px-1.5 rounded text-captionXs font-bold leading-4;
  }

  :deep(.nc-ask-ai-tag-agreed) {
    @apply bg-nc-bg-green-light text-nc-content-green-dark;
  }

  :deep(.nc-ask-ai-tag-open) {
    @apply bg-nc-bg-orange-light text-nc-content-orange-dark;
  }

  :deep(.nc-ask-ai-tag-next) {
    @apply bg-nc-bg-brand text-nc-content-brand;
  }

  // A quiet source marker after the sentence: small, one line, lighter than the text it cites.
  :deep(.nc-ask-ai-cite) {
    @apply ml-1 px-1 rounded bg-nc-bg-gray-medium text-[10px] font-medium leading-[14px] text-nc-content-gray-subtle2 whitespace-nowrap cursor-pointer align-[1px];

    &:hover {
      @apply bg-nc-bg-purple-dark text-nc-content-purple-dark;
    }
  }
}
</style>
