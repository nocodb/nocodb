export const useInterfacePermissions = createSharedComposable(() => {
  const isInterfaceOnlyUser = computed(() => false)

  const maybeNavigateToInterfaceOnlyBase = async (_base: NcProject) => false

  const isInterfacesUiEnabled = computed(() => false)

  const baseHasRealRole = (_base?: NcProject | null) => false

  const isInterfaceScriptRunBlocked = computed(() => false)

  const canRunInterfaceScripts = computed(() => false)

  return {
    isInterfaceOnlyUser,
    maybeNavigateToInterfaceOnlyBase,
    isInterfacesUiEnabled,
    baseHasRealRole,
    isInterfaceScriptRunBlocked,
    canRunInterfaceScripts,
  }
})
