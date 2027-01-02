<script lang="ts" setup>
import StarterKit from '@tiptap/starter-kit'
import TaskList from '@tiptap/extension-task-list'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import Placeholder from '@tiptap/extension-placeholder'
import CollaborationCursor from '@tiptap/extension-collaboration-cursor'
import { NcCollaboration } from '~/helpers/tiptap/collaboration'
import { NcMarkdownParser, richTextTableExtensions, suggestion } from '~/helpers/tiptap'
import { ResizableImage } from '~/helpers/tiptap/functionality/resizableImage'
import { Markdown } from '~/helpers/tiptap-markdown'
import { getI18n } from '~/plugins/a.i18n'

import {
  HardBreak,
  Italic,
  Link,
  Paragraph,
  Strike,
  TaskItem,
  Underline,
  UserMention,
  UserMentionList,
} from '~/helpers/tiptap-markdown/extensions'

const props = withDefaults(
  defineProps<{
    value?: string | null
    readOnly?: boolean
    syncValueChange?: boolean
    showMenu?: boolean
    fullMode?: boolean
    isFormField?: boolean
    autofocus?: boolean
    placeholder?: string
    renderAsText?: boolean
    hiddenBubbleMenuOptions?: RichTextBubbleMenuOptions[]
    hideMention?: boolean
    /**
     * Ephemeral co-editing identity for this cell. All three must be set for a
     * session to open; every other RichText mount site leaves them undefined and
     * keeps today's single-writer behaviour byte for byte.
     */
    collabTableId?: string | null
    collabRowId?: string | null
    collabColumnId?: string | null
  }>(),
  {
    isFormField: false,
    hiddenBubbleMenuOptions: () => [],
    hideMention: false,
  },
)

const emits = defineEmits(['update:value', 'focus', 'blur', 'close'])

const { fullMode, isFormField, hiddenBubbleMenuOptions } = toRefs(props)

const { appInfo, user } = useGlobal()

const isExpandedFormOpen = inject(IsExpandedFormOpenInj, ref(false))!

const rowHeight = inject(RowHeightInj, ref(1 as const))

const readOnlyCell = inject(ReadonlyInj, ref(false))

const isForm = inject(IsFormInj, ref(false))

const isGrid = inject(IsGridInj, ref(false))

const isSurveyForm = inject(IsSurveyFormInj, ref(false))

const isGallery = inject(IsGalleryInj, ref(false))

const isKanban = inject(IsKanbanInj, ref(false))

const cellAriaLabel = useCellAriaLabel()

const isFocused = ref(false)

// Tracks whether the user has actually typed into this editor since it was last synced from the
// bound value. Used to decide whether an external (collaborative) value change may be pushed into
// a focused editor: a focused-but-idle viewer has no local edits to protect, so it must still sync.
const hasLocalEdits = ref(false)

const keys = useMagicKeys()

const meta = inject(MetaInj)!

const basesStore = useBases()

const { basesUser } = storeToRefs(basesStore)

const baseUsers = computed(() => (meta.value.base_id ? basesUser.value.get(meta.value.base_id) || [] : []))

const workspaceStore = useWorkspace()

const { activeWorkspaceId } = storeToRefs(workspaceStore)

const { activeProjectId } = storeToRefs(basesStore)

const { $api, $e } = useNuxtApp()

const { t } = useI18n()

// Resolved once, synchronously — the Yjs binding is a tiptap extension, so it is
// fixed when the editor is constructed. A read-only editor never opens a session:
// the user gets today's behaviour, the session keyspace stays bounded to actual
// editors, and nobody types into a buffer the server would silently drop.
const collabSession = props.readOnly
  ? null
  : useCellCollabSession({
      tableId: props.collabTableId,
      rowId: props.collabRowId,
      columnId: props.collabColumnId,
      workspaceId: activeWorkspaceId.value,
      baseId: activeProjectId.value,
    })

const collab = collabSession?.active ? collabSession : null

// Latches true once the shared document can be trusted to represent this cell.
// Until then `onUpdate` does not propagate to vModel.
const collabAuthoritative = ref(false)

/**
 * Latches true when a session we asked for never materialised.
 *
 * `active` only means the client-side gates passed and a subscribe was sent.
 * The server refuses silently — session cap, plan check, per-resource
 * authorization — and every refusal is designed to leave the client on its
 * normal single-writer path. `synced` simply never flips, so without this the
 * editor waits forever: it was mounted EMPTY for the CRDT to fill, and nothing
 * ever fills it, leaving a blank editor over a non-empty cell that then saves
 * the blank over real text.
 */
const collabRefused = ref(false)

// The session went stale: no Markdown edits until the stored value is reloaded.
const collabReloadLocked = ref(false)

/**
 * While a confirmed session is live the SERVER owns persistence — it derives
 * the markdown from the CRDT and writes the cell on a debounce. The client must
 * not also write, or two writers race over one value. The updated value comes
 * back through the normal realtime data broadcast, like any other user's edit.
 */
const collabOwnsPersistence = computed(() => !!collab && collabAuthoritative.value)

const localRowHeight = computed(() => {
  if (readOnlyCell.value && !isExpandedFormOpen.value && (isGallery.value || isKanban.value)) return 6

  return rowHeight.value
})

const shouldShowLinkOption = computed(() => {
  return isFormField.value ? isFocused.value : true
})

const editorDom = ref<HTMLElement | null>(null)

const richTextLinkOptionRef = ref<HTMLElement | null>(null)

const vModel = computed({
  get: () => {
    return NcMarkdownParser.preprocessMarkdown(props.value, true)
  },
  set: (v: any) => {
    emits('update:value', v)
  },
})

const mentionUsers = computed(() => {
  return baseUsers.value.filter((user) => user.deleted !== true)
})

const getTiptapExtensions = () => {
  const extensions = [
    StarterKit.configure({
      heading: isFormField.value ? false : undefined,
      strike: false,
      hardBreak: false,
      italic: false,
      paragraph: false,
      // Yjs owns undo/redo when co-editing; two history stacks over one document
      // desync every peer on the first undo.
      ...(collab ? { history: false } : {}),
    }),
    // Marks
    Strike,
    Underline,
    Link,
    Italic,

    // Nodes
    ResizableImage,
    Paragraph,
    HardBreak,
    TaskList,
    TaskItem.configure({
      nested: true,
    }),
    ...richTextTableExtensions,
    Placeholder.configure({
      emptyEditorClass: 'is-editor-empty',
      placeholder: props.placeholder,
    }),
    Markdown.configure({
      breaks: true,
      transformPastedText: true,
      renderImagesAsLinks: !isEeUI,
      preserveLeadingSpaces: true,
    }),
  ]

  if (appInfo.value.ee && !props.hideMention) {
    extensions.push(
      UserMention.configure({
        suggestion: {
          ...suggestion(UserMentionList),
          items: ({ query }) =>
            mentionUsers.value
              .map((user) => ({
                id: user.id,
                name: user.display_name,
                email: user.email,
                meta: user.meta,
              }))
              .filter((user) => searchCompare([user.name, user.email], query)),
        },
        users: unref(mentionUsers.value),
        currentUser: unref(user.value),
      }),
    )
  }

  if (collab) {
    extensions.push(
      NcCollaboration.configure({ document: collab.ydoc!, field: 'default' }),
      // CollaborationCursor only reads `provider.awareness`, so the transport's
      // Awareness instance is passed directly rather than wrapping a y-websocket
      // provider we do not have.
      CollaborationCursor.configure({
        provider: { awareness: collab.awareness! },
        user: collab.user!,
      }),
    )
  }

  return extensions
}

const editor = useEditor({
  // With Collaboration the document comes from the Y.Doc; seeding is the granted
  // bootstrapper's job (see the watcher below). Passing content here too would
  // make EVERY client insert its copy and Yjs would merge them into duplicated
  // text — the exact bug the server's single-seeder grant exists to prevent.
  content: collab ? '' : vModel.value,
  extensions: getTiptapExtensions(),
  onUpdate: ({ editor }) => {
    hasLocalEdits.value = true
    // The server writes this cell while a confirmed session is live; see
    // collabOwnsPersistence.
    if (collabOwnsPersistence.value) return
    // Yjs is not authoritative until the session has converged AND holds content.
    // Before that the shared doc is empty for reasons that have nothing to do
    // with the cell's value, and letting that empty document flow into vModel
    // would save a blank cell over real text. A refused session never converges,
    // so it falls through to the normal save instead of waiting forever.
    if (collab && !collabRefused.value) return
    // Loading content also lands here
    if (props.readOnly) return
    const markdown = editor.storage.markdown.getMarkdown()
    if (markdown !== vModel.value) vModel.value = markdown
  },
  editable: !props.readOnly,
  autofocus: props.autofocus,
  editorProps: {
    // Name the editable region after its field, or its placeholder elsewhere. A plain object:
    // TipTap spreads it over its default role at creation, and setProps replaces the defaults.
    attributes: {
      role: 'textbox',
      ...(cellAriaLabel.value || props.placeholder ? { 'aria-label': cellAriaLabel.value || props.placeholder } : {}),
    },
  },
  onFocus: () => {
    isFocused.value = true
    emits('focus')
  },
  onBlur: (e) => {
    if (
      !(e?.event?.relatedTarget as HTMLElement)?.closest(
        '.bubble-menu, .nc-textarea-rich-editor, .nc-rich-text, .tippy-box, .mention, .nc-mention-list, .tippy-content, .nc-rich-text-table-menu',
      )
    ) {
      isFocused.value = false
      emits('blur')
    }
  },
})

const setEditorContent = (contentMd: any) => {
  if (!editor.value) return

  editor.value.commands.setContent(contentMd, false)
}

const markdownMode = useRichTextMarkdownMode({
  // Collab: the stored value lags the shared document, so read the editor.
  readMarkdown: () => (collabOwnsPersistence.value ? editor.value?.storage.markdown.getMarkdown() : props.value) ?? '',
  save: (markdown) => {
    if (collabOwnsPersistence.value) setEditorContent(NcMarkdownParser.preprocessMarkdown(markdown, true))
    else vModel.value = markdown
  },
  loadIntoEditor: (markdown) => {
    setEditorContent(NcMarkdownParser.preprocessMarkdown(markdown, true))
    hasLocalEdits.value = false
  },
})

const { mode: editorMode, isMarkdownMode, source: markdownSource } = markdownMode

// Others in the session: each Markdown edit replaces the whole shared doc and would clobber theirs.
const collabPeerCount = ref(0)
if (collab?.awareness) {
  const awareness = collab.awareness
  const updatePeerCount = () => {
    collabPeerCount.value = [...awareness.getStates().keys()].filter((id) => id !== awareness.clientID).length
  }
  updatePeerCount()
  awareness.on('change', updatePeerCount)
  onBeforeUnmount(() => awareness.off('change', updatePeerCount))
}

const isMarkdownBlockedByPeers = computed(() => collabOwnsPersistence.value && collabPeerCount.value > 0)

const isMarkdownEditable = computed(() =>
  canEditMarkdown({
    readOnly: !!props.readOnly,
    hasCollab: !!collab,
    collabRefused: collabRefused.value,
    collabOwnsPersistence: collabOwnsPersistence.value,
    hasPeers: collabPeerCount.value > 0,
    reloadLocked: collabReloadLocked.value,
  }),
)

// While the server owns the cell, the textarea follows the shared doc.
function syncMarkdownFromSharedDoc() {
  if (!collabOwnsPersistence.value || !editor.value) return
  const markdown = editor.value.storage.markdown.getMarkdown()
  if (isMarkdownBlockedByPeers.value) markdownMode.resetSource(markdown)
  else markdownMode.syncSource(markdown)
}

if (collab) {
  watch(
    editor,
    (current, previous) => {
      previous?.off('update', syncMarkdownFromSharedDoc)
      current?.on('update', syncMarkdownFromSharedDoc)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    editor.value?.off('update', syncMarkdownFromSharedDoc)
    // closing with Escape skips the textarea's blur
    reconcileMarkdownWithSharedDoc()
  })
}

const editorModeOptions = computed(() => [
  { value: 'rich', label: t('datatype.RichText'), tooltip: t('datatype.RichText'), icon: 'ncType' as const },
  { value: 'markdown', label: t('general.markdown'), tooltip: t('general.markdown'), icon: 'ncCode' as const },
])

// While co-editing the server stores the editor's version of the typed Markdown:
// show that, and warn when words were dropped.
function reconcileMarkdownWithSharedDoc() {
  if (!collabOwnsPersistence.value || !editor.value || !isMarkdownMode.value) return
  const stored = editor.value.storage.markdown.getMarkdown()
  if (stored === markdownSource.value) return
  if (markdownWordsMissingFrom(markdownSource.value, stored)) {
    message.warning(t('msg.warning.richTextMarkdownNotRepresentable'))
  }
  markdownMode.resetSource(stored)
}

function onEditorModeChange(next: string) {
  if (next !== 'rich' && next !== 'markdown') return
  $e('c:cell:rich-text:markdown:toggle', { mode: next })
  if (next === 'rich') reconcileMarkdownWithSharedDoc()
  markdownMode.setMode(next)
  if (next === 'rich' && !props.readOnly) focusEditor()
}

function onMarkdownSourceInput(e: Event) {
  if (!isMarkdownEditable.value || !(e.target instanceof HTMLTextAreaElement)) return
  markdownMode.updateSource(e.target.value)
}

// Keys stay in the textarea, away from grid and modal shortcuts.
function onMarkdownSourceKeydown(e: KeyboardEvent) {
  e.stopPropagation()
  if (e.key === 'Escape') emits('close')
}

const onFocusWrapper = () => {
  if (isForm.value && !isFormField.value && !props.readOnly && !keys.shift.value) {
    focusEditor()
  }
}

function focusEditor() {
  if (!editor.value) return

  nextTick(() => {
    editor.value?.chain().focus().run()
  })
}

if (collab) {
  /**
   * How long to wait for the server's step1 before deciding the subscribe was
   * refused. Generous: a slow first connect must not be mistaken for a refusal,
   * because falling back seeds the editor from the cell and resumes local saves.
   */
  const COLLAB_CONFIRM_TIMEOUT_MS = 8000

  /**
   * Take over the cell locally: show the stored value and resume normal saves.
   * The editor was mounted empty for the CRDT to fill; when nothing will fill it,
   * this is what keeps the cell editable instead of blank-and-unsaveable.
   */
  function fallBackToLocalEditing() {
    if (collabRefused.value || collabAuthoritative.value) return
    collabRefused.value = true
    // Off the server first, so the local seed below can't reach a session.
    collab?.detach()
    // Before the seed: writing it into the fragment would otherwise latch
    // collabAuthoritative, and onUpdate would stop saving.
    stopFragmentWatch()
    if (vModel.value) setEditorContent(vModel.value)
  }

  const confirmTimer = setTimeout(() => {
    if (collab.serverAcked.value || collabAuthoritative.value) return
    fallBackToLocalEditing()
  }, COLLAB_CONFIRM_TIMEOUT_MS)

  // Gate on serverAcked, NOT synced: the transport flips `synced` itself after
  // its own shorter timeout, which would clear this timer before it can run and
  // make a refusal indistinguishable from a successful sync.
  watch(collab.serverAcked, (acked) => {
    if (acked) clearTimeout(confirmTimer)
  })

  // The server told us outright, so there is nothing to wait for.
  watch(
    collab.refused,
    (isRefused) => {
      if (isRefused) {
        clearTimeout(confirmTimer)
        fallBackToLocalEditing()
      }
    },
    { immediate: true },
  )

  onBeforeUnmount(() => clearTimeout(confirmTimer))

  const fragment = collab.ydoc!.getXmlFragment('default')

  function onFragmentChange() {
    // The seeder's content landing is what makes a non-seeder authoritative.
    if (fragment.length > 0 && !collabAuthoritative.value) {
      collabAuthoritative.value = true
      stopFragmentWatch()
    }
  }

  function stopFragmentWatch() {
    fragment.unobserveDeep(onFragmentChange)
  }

  fragment.observeDeep(onFragmentChange)

  /**
   * How long to wait for the granted seeder's content before taking the cell
   * locally. Longer than the confirm timeout — here the server *did* grant a seat
   * to someone, so content is usually in flight and adopting it is preferable.
   */
  const COLLAB_SEED_WAIT_MS = 10000

  let seedWaitTimer: ReturnType<typeof setTimeout> | undefined

  function armSeedWait() {
    if (seedWaitTimer) return
    seedWaitTimer = setTimeout(() => {
      if (fragment.length > 0 || collabAuthoritative.value) return
      fallBackToLocalEditing()
    }, COLLAB_SEED_WAIT_MS)
  }

  onBeforeUnmount(() => clearTimeout(seedWaitTimer))

  watch(
    [collab.synced, collab.serverAcked, collab.mayBootstrap, editor],
    ([synced, acked, mayBootstrap, editorInstance]) => {
      // `synced` also flips on a refusal and on the transport's own timeout;
      // adopting an empty cell then would stop local saves with nobody persisting.
      if (!synced || !acked || collabRefused.value || !editorInstance || collabAuthoritative.value) return

      // Someone already holds content — adopt it.
      if (fragment.length > 0) {
        collabAuthoritative.value = true
        stopFragmentWatch()
        return
      }

      if (mayBootstrap) {
        // At most one client across the cluster is granted this. If every client
        // seeded, Yjs would merge each copy and duplicate the cell's text once
        // per participant.
        if (vModel.value) setEditorContent(vModel.value)
        collabAuthoritative.value = true
        stopFragmentWatch()
        return
      }

      // Not the seeder, and the document is empty. If the cell is empty too there
      // is nothing to wait for. Otherwise hold: propagating '' here is the
      // data-loss case, and the seeder's content arrives via onFragmentChange.
      if (!vModel.value) {
        collabAuthoritative.value = true
        stopFragmentWatch()
        return
      }

      // Holding, but not forever. The grant is cluster-wide, so if the seeder
      // disconnected before seeding nobody else will ever be granted it and the
      // wait cannot resolve — leaving a blank editor over a non-empty cell that
      // saves nothing. Bounded wait, then take the cell locally.
      armSeedWait()
    },
    { immediate: true },
  )

  onScopeDispose(stopFragmentWatch)

  /** The cell's stored markdown, or undefined when it can't be read. */
  async function readStoredCellValue(): Promise<string | null | undefined> {
    const column = meta.value?.columns?.find((c) => c.id === props.collabColumnId)
    if (!column?.title || !meta.value?.id || !meta.value.base_id || !props.collabRowId) return undefined
    try {
      const row = (await $api.dbTableRow.read(
        NOCO,
        meta.value.base_id,
        meta.value.id,
        encodeURIComponent(props.collabRowId),
      )) as Record<string, any>
      return row?.[column.title] ?? null
    } catch {
      return undefined
    }
  }

  // The session this editor co-edited is gone and our copy may be older than
  // storage: reload the stored value and save the normal way from here on.
  watch(collab.stale, async (isStale) => {
    if (!isStale) return
    clearTimeout(confirmTimer)
    clearTimeout(seedWaitTimer)
    stopFragmentWatch()
    collabAuthoritative.value = false
    collabRefused.value = true
    collabReloadLocked.value = true
    hasLocalEdits.value = false
    editor.value?.setEditable(false)
    const discarded = collab.discardedLocalEdits.value ? editor.value?.storage.markdown.getMarkdown() : undefined
    const stored = await readStoredCellValue()
    // vModel may predate the change that made this session stale, so editing on
    // top of it could save over newer content. Stay read-only instead.
    if (stored === undefined) {
      message.warning(getI18n().global.t('msg.warning.collabStaleReloadFailed'))
      return
    }
    setEditorContent(stored ?? '')
    markdownMode.resetSource(stored)
    collabReloadLocked.value = false
    // Compared after the round-trip, so markdown formatting differences don't count.
    if (discarded !== undefined && textMissingFrom(discarded, editor.value?.storage.markdown.getMarkdown() ?? '')) {
      message.warning(getI18n().global.t('msg.warning.collabStaleEditsDiscarded'))
    }
    editor.value?.setEditable(!props.readOnly)
  })
}

// Yjs owns the document when co-editing is active; the setContent() below is a
// full-document replace, which would blow away the binding's state on every peer
// save. Off the collab path this stays exactly as it was.
if (props.syncValueChange && !collab) {
  watch([vModel, editor], () => {
    // Skip while the user has uncommitted local input that re-running `setContent` would destroy —
    // either they're actively typing (`hasLocalEdits`, keystrokes already flow out via `onUpdate` →
    // `vModel`) or they're mid-IME/CJK composition (`view.composing`; ProseMirror defers transactions
    // until `compositionend`, so `onUpdate` hasn't fired yet and `hasLocalEdits` is still false).
    // Applying an external change in either case would reset the document and jump/corrupt the caret.
    // We still push external value changes in when the editor is NOT focused (e.g. switching which
    // record/field this editor is bound to) OR when it's focused but idle — e.g. someone opened the
    // long-text editor merely to read it while another user updated the same field. Without this, the
    // open editor keeps showing stale content and the concurrent change appears to "disappear".
    if (isFocused.value && (hasLocalEdits.value || editor.value?.view?.composing)) return

    setEditorContent(isFormField.value ? (vModel.value || '')?.replace(/(<br\s*\/?>)+$/g, '') : vModel.value)

    // Content now mirrors the bound value again — clear the dirty flag so subsequent external
    // changes keep syncing.
    hasLocalEdits.value = false
  })
}

watch(
  () => props.value,
  (value) => {
    if (!collabOwnsPersistence.value) markdownMode.syncSource(value)
  },
)

// Reset the local-edits flag whenever the editor loses focus so the next external value change is
// applied even if the user had typed earlier.
watch(isFocused, (focused) => {
  if (!focused) hasLocalEdits.value = false
})

if (isFormField.value) {
  watch([props, editor], () => {
    if (props.readOnly) {
      editor.value?.setEditable(false)
    } else {
      editor.value?.setEditable(true)
    }
  })
}

onMounted(() => {
  if (fullMode.value || isSurveyForm.value) {
    nextTick(() => {
      editor.value?.commands.focus('end')
    })
  }
})

useEventListener(
  editorDom,
  'focusout',
  (e: FocusEvent) => {
    const targetEl = e?.relatedTarget as HTMLElement
    if (
      targetEl?.classList?.contains('tiptap') ||
      !targetEl?.closest(
        '.bubble-menu, .tippy-content, .nc-textarea-rich-editor,  .tippy-box, .mention, .nc-mention-list, .tippy-content, .nc-rich-text-table-menu',
      )
    ) {
      isFocused.value = false
      emits('blur')
    }
  },
  true,
)
useEventListener(
  richTextLinkOptionRef,
  'focusout',
  (e: FocusEvent) => {
    const targetEl = e?.relatedTarget as HTMLElement
    if (
      !targetEl &&
      (e.target as HTMLElement)?.closest(
        '.bubble-menu, .tippy-content, .nc-textarea-rich-editor, .tippy-box, .mention, .nc-mention-list, .tippy-content, .nc-rich-text-table-menu',
      )
    )
      return

    if (
      !targetEl?.closest(
        '.bubble-menu, .tippy-content, .nc-textarea-rich-editor,  .tippy-box, .mention, .nc-mention-list, .tippy-content, .nc-rich-text-table-menu',
      )
    ) {
      isFocused.value = false
      emits('blur')
    }
  },
  true,
)
onClickOutside(editorDom, (e) => {
  if (!isFocused.value) return

  const targetEl = e?.target as HTMLElement

  if (
    !targetEl?.closest(
      '.bubble-menu,.tippy-content, .nc-textarea-rich-editor, .tippy-box, .mention, .nc-mention-list, .tippy-content, .nc-rich-text-table-menu',
    )
  ) {
    isFocused.value = false
    emits('blur')
  }
})
</script>

<template>
  <div
    class="nc-rich-text h-full focus:outline-none"
    :class="{
      'flex flex-col flex-grow nc-rich-text-full': fullMode,
      'nc-rich-text-embed flex flex-col pl-1 w-full': !fullMode,
      'readonly': readOnly,
      'nc-form-rich-text-field !p-0 relative': isFormField,
      'nc-rich-text-grid': isGrid,
    }"
    :tabindex="readOnlyCell || isFormField ? -1 : 0"
    @focus="onFocusWrapper"
  >
    <div v-if="renderAsText" class="truncate">
      <span v-if="editor"> {{ editor?.getText() ?? '' }}</span>
    </div>
    <template v-else>
      <div
        v-if="(showMenu && !readOnly && !isFormField) || fullMode"
        class="absolute top-0 right-0.5"
        :class="{
          'flex rounded-tr-2xl overflow-hidden w-full': fullMode || isForm,
          'max-w-[calc(100%_-_198px)]': fullMode,
          'nc-rich-text-form-toolbar justify-start !left-0 !right-0 !max-w-full !rounded-none': isForm,
          'justify-end xs:hidden max-w-[calc(100%_-_2px)]': !isForm,
        }"
      >
        <div
          v-if="fullMode"
          class="nc-rich-text-mode-toggle flex-none flex items-center h-11 pl-1 pr-2 border-r-1 border-nc-border-gray-light"
        >
          <NcSegmented
            :value="editorMode"
            :options="editorModeOptions"
            :aria-label="$t('labels.richTextEditorMode')"
            @update:value="onEditorModeChange"
          />
        </div>
        <div v-if="!readOnly && !isMarkdownMode" class="nc-scrollbar-thin relative">
          <CellRichTextSelectedBubbleMenu
            v-if="editor"
            :editor="editor"
            embed-mode
            :hide-mention="hideMention"
            :is-form-field="isFormField"
            :enable-close-button="fullMode"
            @close="emits('close')"
          />
        </div>
        <div v-else class="flex items-center h-11 pr-0.5">
          <NcButton type="text" size="small" :aria-label="$t('general.close')" @click="emits('close')">
            <GeneralIcon icon="close" />
          </NcButton>
        </div>
      </div>
      <!-- The bar above is hidden on phones, so the dialog needs its own close button there -->
      <div v-if="fullMode" class="hidden xs:flex items-center absolute top-0 right-1 h-11">
        <NcButton type="text" size="small" :aria-label="$t('general.close')" @click="emits('close')">
          <GeneralIcon icon="close" />
        </NcButton>
      </div>
      <CellRichTextSelectedBubbleMenuPopup
        v-if="editor && !isFormField && !isForm"
        :editor="editor"
        :hide-mention="hideMention"
        hide-on-select-all-sortcut
        :keep-in-editor="fullMode"
      />

      <template v-if="shouldShowLinkOption">
        <CellRichTextLinkOrImageOptions
          v-if="editor"
          ref="richTextLinkOptionRef"
          :editor="editor"
          :is-form-field="isFormField"
          @blur="isFocused = false"
        />
      </template>

      <textarea
        v-if="isMarkdownMode"
        :value="markdownSource"
        :readonly="!isMarkdownEditable"
        :aria-label="cellAriaLabel || $t('general.markdown')"
        spellcheck="false"
        class="nc-rich-text-markdown-source mt-2.5 flex-grow nc-scrollbar-thin"
        :class="{ 'nc-rich-text-markdown-source--with-hint': isMarkdownBlockedByPeers }"
        data-testid="nc-rich-text-markdown-source"
        @input="onMarkdownSourceInput"
        @blur="reconcileMarkdownWithSharedDoc"
        @keydown="onMarkdownSourceKeydown"
        @selectstart.capture.stop
        @mousedown.stop
      />
      <NcTooltip
        v-if="isMarkdownMode && isMarkdownBlockedByPeers"
        show-on-truncate-only
        class="nc-rich-text-markdown-peers-hint mt-1 truncate text-bodySm text-nc-content-gray-muted"
        data-testid="nc-rich-text-markdown-peers-hint"
      >
        {{ $t('msg.info.richTextMarkdownReadOnlyWhileCoEditing') }}
      </NcTooltip>
      <EditorContent
        v-show="!isMarkdownMode"
        ref="editorDom"
        :editor="editor"
        class="nc-rich-text-content flex flex-col nc-textarea-rich-editor w-full"
        :class="{
          'mt-2.5 flex-grow': fullMode,
          'nc-scrollbar-thin': !fullMode || (!fullMode && isExpandedFormOpen),
          'flex-grow': isExpandedFormOpen,
          [`!overflow-hidden nc-rich-truncate nc-line-clamp-${rowHeightTruncateLines(localRowHeight)}`]:
            !fullMode && readOnly && localRowHeight && !isExpandedFormOpen && !isForm,
        }"
        @click="readOnly ? handleDompurifyLinkClick($event) : undefined"
        @keydown.alt.stop
        @keydown.alt.enter.stop
        @keydown.shift.enter.stop
        @keydown.down.stop
        @keydown.left.stop
        @keydown.right.stop
        @keydown.up.stop
        @keydown.delete.stop
        @selectstart.capture.stop
        @mousedown.stop
        @keydown.esc="handleOnEscRichTextEditor($event, editor)"
      />
      <div v-if="isFormField && !readOnly" class="nc-form-field-bubble-menu-wrapper overflow-hidden">
        <div
          :class="isFocused ? 'max-h-[50px]' : 'max-h-0'"
          :style="{
            transition: 'max-height 0.2s ease-in-out',
          }"
        >
          <CellRichTextSelectedBubbleMenu
            v-if="editor"
            :editor="editor"
            embed-mode
            is-form-field
            :hidden-options="hiddenBubbleMenuOptions"
            :hide-mention="hideMention"
          />
        </div>
      </div>
    </template>
  </div>
</template>

<style lang="scss">
// Remote collaborator carets. CollaborationCursor renders these spans with an
// inline colour per user; without these rules they have no geometry and are
// invisible.
.nc-rich-text {
  .collaboration-cursor__caret {
    @apply relative pointer-events-none;

    border-left: 1px solid;
    border-right: 1px solid;
    margin-left: -1px;
    margin-right: -1px;
    word-break: normal;
  }

  .collaboration-cursor__label {
    @apply absolute left-[-1px] text-white whitespace-nowrap select-none;

    top: -1.4em;
    border-radius: 3px 3px 3px 0;
    font-size: 12px;
    font-weight: 500;
    line-height: normal;
    padding: 0.1rem 0.3rem;
    user-select: none;
  }
}

.nc-text-rich-scroll {
  &::-webkit-scrollbar-thumb {
    @apply bg-transparent;
  }
}
.nc-text-rich-scroll:hover {
  &::-webkit-scrollbar-thumb {
    @apply bg-nc-bg-gray-medium;
  }
}

// Phones cannot fit the form toolbar on one line, so it wraps and sits above the text
@media (max-width: 480px) {
  .nc-rich-text-embed > .nc-rich-text-form-toolbar {
    position: relative;
    width: calc(100% + 4px);
    max-width: none !important;
    margin-left: -4px;
    padding: 0 4px;
    border-bottom: 1px solid var(--nc-border-gray-light);

    > div {
      width: 100%;
    }

    .bubble-menu.embed-mode {
      display: grid;
      grid-template-columns: repeat(8, minmax(0, 1fr));
      gap: 0;
      padding: 0 !important;

      .divider {
        display: none;
      }

      .nc-button {
        width: 100%;
        height: 2.75rem;
        padding: 0;
        margin-top: 0 !important;
        vertical-align: top;
      }
    }
  }
}

.nc-rich-text-embed {
  .ProseMirror {
    @apply !border-transparent !max-h-full;
  }
  &:not(.nc-form-rich-text-field):not(.nc-rich-text-grid) {
    .ProseMirror {
      min-height: 8rem;
    }
  }

  &.nc-form-rich-text-field {
    .ProseMirror {
      padding: 0;
    }
    &.readonly {
      ul[data-type='taskList'] li input[type='checkbox'] {
        background-color: var(--nc-bg-gray-dark) !important;
        &:not(:checked) {
          @apply !border-nc-border-gray-extradark;
        }
        &:focus {
          box-shadow: none !important;
          background-color: var(--nc-bg-gray-dark) !important;
        }
      }
    }
  }
  &.readonly {
    .nc-textarea-rich-editor {
      .ProseMirror {
        resize: none;
        white-space: pre-line;
      }
    }
  }
  &.allow-vertical-resize:not(.readonly) {
    .ProseMirror {
      @apply nc-scrollbar-thin;

      overflow-y: auto;
      overflow-x: hidden;
      resize: vertical;
      min-width: 100%;
      max-height: min(800px, calc(100vh - 200px)) !important;

      @supports (height: 100dvh) {
        max-height: min(800px, calc(100dvh - 200px)) !important;
      }
    }
  }
}

.nc-rich-text-full {
  @apply px-3;
  .ProseMirror {
    @apply !p-2 !h-[min(797px,100dvh_-_170px)] !w-[min(1256px,100vw_-_124px)];
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: thin !important;
    resize: both;
    min-height: 215px;
    max-height: min(797px, calc(100vh - 170px));
    min-width: 256px;
    max-width: min(1256px, 100vw - 126px);

    @supports (height: 100dvh) {
      max-height: min(797px, calc(100dvh - 170px));
    }

    @media (max-width: 767px) {
      min-width: 100%;
      max-width: min(1256px, 100vw - 58px);
    }
  }
  &.readonly {
    .ProseMirror {
      @apply bg-nc-bg-gray-extralight;
    }
  }
}

.nc-rich-text-full .nc-rich-text-markdown-source {
  @apply p-2 h-[min(797px,100dvh_-_170px)] w-[min(1256px,100vw_-_124px)] font-dmmono text-sm leading-6 rounded-lg outline-none
    border-1 border-nc-border-gray-medium bg-nc-bg-default text-nc-content-gray;
  resize: both;
  white-space: pre-wrap;
  min-height: 215px;
  max-height: min(797px, calc(100vh - 170px));
  min-width: 256px;
  max-width: min(1256px, 100vw - 126px);

  @supports (height: 100dvh) {
    max-height: min(797px, calc(100dvh - 170px));
  }

  @media (max-width: 767px) {
    min-width: 100%;
    max-width: min(1256px, 100vw - 58px);
  }

  &:focus:not([readonly]) {
    @apply border-nc-border-brand;
  }

  &[readonly] {
    @apply bg-nc-bg-gray-extralight;
  }

  // room for the co-editing hint below (mt-1 + one line)
  &.nc-rich-text-markdown-source--with-hint {
    height: min(773px, calc(100vh - 194px));
    max-height: min(773px, calc(100vh - 194px));

    @supports (height: 100dvh) {
      height: min(773px, calc(100dvh - 194px));
      max-height: min(773px, calc(100dvh - 194px));
    }
  }
}

.nc-textarea-rich-editor {
  &.nc-rich-truncate {
    .tiptap.ProseMirror {
      display: -webkit-box;
      max-width: 100%;
      -webkit-box-orient: vertical;
      word-break: break-word;
    }
    &.nc-line-clamp-1 .tiptap.ProseMirror {
      -webkit-line-clamp: 1;
    }
    &.nc-line-clamp-2 .tiptap.ProseMirror {
      -webkit-line-clamp: 2;
    }
    &.nc-line-clamp-3 .tiptap.ProseMirror {
      -webkit-line-clamp: 3;
    }
    &.nc-line-clamp-4 .tiptap.ProseMirror {
      -webkit-line-clamp: 4;
    }
  }
  .tiptap p.is-editor-empty:first-child::before {
    color: #9aa2af;
    content: attr(data-placeholder);
    float: inline-start;
    height: 0;
    pointer-events: none;
  }
  .ProseMirror {
    @apply flex-grow pt-1.5 border-1 border-nc-border-gray-medium rounded-lg;

    > * {
      @apply ml-1;
    }
  }
  .ProseMirror-focused {
    // remove all border
    outline: none;
    @apply border-nc-border-brand;
  }
}
.nc-form-field-bubble-menu-wrapper {
  @apply absolute -bottom-9 left-1/2 z-50 rounded-lg;
  transform: translateX(-50%);
  box-shadow: var(--nc-shadow-overlay);
}
</style>
