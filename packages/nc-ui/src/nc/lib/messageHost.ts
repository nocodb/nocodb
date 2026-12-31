import { type AppContext, type CSSProperties, TransitionGroup, type VNodeChild, h, render, shallowReactive } from 'vue'
import GeneralLoader from '../../general/Loader.vue'
import { ANT_MESSAGE_DURATION, ANT_MESSAGE_MAX_COUNT } from './constants'

export interface MessageArgs {
  /** A message with the key of one on screen replaces it */
  key?: string
  content?: VNodeChild | (() => VNodeChild)
  type?: 'success' | 'error' | 'info' | 'warning' | 'loading'
  /** How screen readers announce it; taken from `type` when not set */
  role?: 'alert' | 'status'
  /** Seconds on screen; 0 keeps it until it is closed */
  duration?: number
  class?: string
  style?: CSSProperties
  onClose?: () => void
  onClick?: (event: MouseEvent) => void
}

interface Notice extends MessageArgs {
  key: string
  version: number
}

/** Closes the message. Awaiting it resolves once the message is gone. */
export interface MessageHandle extends PromiseLike<boolean> {
  (): void
}

const notices = shallowReactive<Notice[]>([])

const timers = new Map<string, ReturnType<typeof setTimeout>>()

let appContext: AppContext | null = null

let host: HTMLElement | undefined

let count = 0

/** Gives messages the app's plugins, such as i18n */
export const setMessageAppContext = (context: AppContext) => {
  appContext = context
}

const stopTimer = (key: string) => {
  clearTimeout(timers.get(key))
  timers.delete(key)
}

const close = (key: string) => {
  const index = notices.findIndex((notice) => notice.key === key)
  if (index < 0) return

  stopTimer(key)
  const [notice] = notices.splice(index, 1)
  notice!.onClose?.()
}

const startTimer = ({ key, duration = ANT_MESSAGE_DURATION }: Notice) => {
  stopTimer(key)
  if (duration)
    timers.set(
      key,
      setTimeout(() => close(key), duration * 1000),
    )
}

const MessageHost = () =>
  h(TransitionGroup, { name: 'nc-message', tag: 'div', class: 'ant-message' }, () =>
    notices.map((notice) =>
      h(
        'div',
        {
          key: notice.key,
          class: ['ant-message-notice', notice.class],
          style: notice.style,
          onClick: notice.onClick,
        },
        h(
          'div',
          {
            // A replaced message swaps in place instead of fading out next to the new one
            key: notice.version,
            class: 'ant-message-notice-content',
            role: notice.role ?? (notice.type === 'error' ? 'alert' : 'status'),
            onMouseenter: () => stopTimer(notice.key),
            onMouseleave: () => startTimer(notice),
          },
          h('div', { class: ['ant-message-custom-content', notice.type && `ant-message-${notice.type}`] }, [
            notice.type === 'loading' && h(GeneralLoader, { size: 'regular', class: 'me-2' }),
            h('span', { class: 'ant-message-text' }, [typeof notice.content === 'function' ? notice.content() : notice.content]),
          ]),
        ),
      ),
    ),
  )

const mountHost = () => {
  if (host) return

  host = document.createElement('div')
  document.body.append(host)
  const node = h(MessageHost)
  node.appContext = appContext
  render(node, host)
}

export const openMessage = (args: MessageArgs): MessageHandle => {
  mountHost()

  const key = args.key ?? `message_${++count}`
  const index = notices.findIndex((notice) => notice.key === key)

  const closed = new Promise<boolean>((resolve) => {
    const notice: Notice = {
      ...args,
      key,
      version: index < 0 ? 0 : notices[index]!.version + 1,
      onClose: () => {
        args.onClose?.()
        resolve(true)
      },
    }

    if (index < 0) notices.push(notice)
    else notices.splice(index, 1, notice)
    startTimer(notice)
  })

  while (notices.length > ANT_MESSAGE_MAX_COUNT) close(notices[0]!.key)

  return Object.assign(() => close(key), {
    then: closed.then.bind(closed),
  }) as MessageHandle
}

/** Closes one message, or all of them */
export const destroyMessage = (key?: string) => (key === undefined ? notices.map((notice) => notice.key) : [key]).forEach(close)
