export const useActionPane = createSharedComposable(() => {
  const isViewActionsEnabled = computed(() => false)

  const actionPanelSize = ref(40)
  const isPanelExpanded = ref(false)

  const isInterfaceRunsOpen = ref(false)

  const toggleActionPanel = () => {}

  const openActionPane = () => {}

  const addScriptExecution = (..._args: any) => {}

  const removeScriptExecution = (..._args: any) => {}

  const clearAllExecutions = () => {}

  const clearFinishedExecutions = (..._args: any) => {}

  const executions = computed(() => [])

  return {
    isPanelExpanded,
    isInterfaceRunsOpen,
    actionPanelSize,
    toggleActionPanel,
    openActionPane,
    addScriptExecution,
    removeScriptExecution,
    clearAllExecutions,
    clearFinishedExecutions,
    executions,
    isViewActionsEnabled,
  }
})
