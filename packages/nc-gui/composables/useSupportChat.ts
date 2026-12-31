/** The Chatwoot support chat, for the buttons that open it. */
export function useSupportChat() {
  const { t } = useI18n()

  const { appInfo } = useGlobal()

  const { isChatWootEnabled } = useProvideChatwoot()

  const { isModalVisible: isSupportChatOpen } = useChatWoot()

  const isSupportChatAvailable = computed(() => !!appInfo.value.ee && isChatWootEnabled.value)

  function toggleSupportChat() {
    // The script can be blocked, or still loading.
    if (!ncIsFunction(window.$chatwoot?.toggle)) {
      message.info({
        title: t('msg.info.supportChatUnavailable'),
        content: t('msg.info.supportChatUnavailableSubtitle'),
      })
      return
    }

    window.$chatwoot.toggle(isSupportChatOpen.value ? 'hide' : 'show')
  }

  return { isSupportChatAvailable, isSupportChatOpen, toggleSupportChat }
}
