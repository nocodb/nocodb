<script lang="ts" setup>
import { diff } from 'deep-object-diff'
import {
  IntegrationsType,
  buildSqlAuthSsl,
  isSecretRef,
  isVaultReferenceablePath,
  sslModeFromConfig,
  validateAndExtractSSLProp,
} from 'nocodb-sdk'
import { defineAsyncComponent } from 'vue'
import {
  type CertTypes,
  ClientType,
  type DatabricksConnection,
  type DefaultConnection,
  type ProjectCreateForm,
  type SQLiteConnection,
  SSLUsage,
  type SnowflakeConnection,
  clientTypes as _clientTypes,
} from '#imports'

const props = defineProps<{
  open: boolean
  connectionType?: ClientType
  loadDatasourceInfo?: boolean
  baseId?: string
}>()

const emit = defineEmits(['update:open'])

// Define Monaco Editor as an async component
const MonacoEditor = defineAsyncComponent(() => import('~/components/monaco/Editor.vue'))

const vOpen = useVModel(props, 'open', emit)

const connectionType = computed(() => props.connectionType ?? ClientType.MYSQL)

const {
  isFromIntegrationPage,
  pageMode,
  IntegrationsPageMode,
  activeIntegration,
  saveIntegration,
  updateIntegration,
  integrationsIconMap,
} = useIntegrationStore()

const isEditMode = computed(() => pageMode.value === IntegrationsPageMode.EDIT)

const testSuccess = ref(false)

const testingConnection = ref(false)

const form = ref<any>()

const { api } = useApi()

const { activeWorkspaceId } = storeToRefs(useWorkspace())

const { $e } = useNuxtApp()

const { t } = useI18n()

const { appInfo } = useGlobal()

const { isUIAllowed } = useRoles()

// Workspace scope needs `integrationManage`, base scope `baseIntegrationCreate`.
// Base-scope edits are also creator-only; the entry points (canEditIntegration) enforce that.
const canManageIntegration = computed(() => isUIAllowed(props.baseId ? 'baseIntegrationCreate' : 'integrationManage'))

const creatingSource = ref(false)

const _getDefaultConnectionConfig = (client = ClientType.MYSQL) => {
  const config = getDefaultConnectionConfig(client)
  if ('database' in config.connection) {
    config.connection.database = ''
  }

  if (client === ClientType.SQLITE && config.connection?.connection?.filename) {
    config.connection.connection.filename = ''
  }
  return config
}

const defaultFormState = (client = ClientType.MYSQL) => {
  return {
    title: '',
    dataSource: { ..._getDefaultConnectionConfig(client) },
    sslUse: SSLUsage.No,
    extraParameters: [],
    is_private: false,
  }
}

const formState = ref<ProjectCreateForm>(defaultFormState())

const activeIntegrationformState = ref<ProjectCreateForm>(defaultFormState())

const isEnabledSaveChangesBtn = ref(false)

const { blockMssql, showUpgradeToUseMssql, blockOracle, showUpgradeToUseOracle, showEEFeatures } = useEeConfig()

const easterEgg = ref(false)

const easterEggCount = ref(0)

const useSslExpansionPanel = ref<string[]>([])

const advancedOptionsExpansionPanel = ref<string[]>([])

const isLoading = ref<boolean>(false)

const maskedPassword = ref<boolean>(false)

const maskedPasswordHelp = computed(() => {
  return maskedPassword.value ? 'Re-enter your password to test or update connection' : undefined
})

const maskedToken = ref<boolean>(false)

const maskedTokenHelp = computed(() => {
  return maskedToken.value ? 'Re-enter your token to test or update connection' : undefined
})

const isDisabledSubmitBtn = computed(() => {
  if (isEditMode.value) {
    return !testSuccess.value && !isEnabledSaveChangesBtn.value
  }
  return !testSuccess.value
})

// A vault-backed credential replaces its plain input.
const isVaultModeUser = ref(false)

const isVaultModePassword = ref(false)

const isVaultBackedUser = computed(
  () => isVaultModeUser.value || isSecretRef((formState.value.dataSource.connection as DefaultConnection).user),
)

const isVaultBackedPassword = computed(
  () => isVaultModePassword.value || isSecretRef((formState.value.dataSource.connection as DefaultConnection).password),
)

function setCredential(field: 'user' | 'password', value: string | null) {
  ;(formState.value.dataSource.connection as DefaultConnection)[field] = value ?? ''
}

const onEasterEgg = () => {
  easterEggCount.value += 1
  if (easterEggCount.value >= 2) {
    easterEgg.value = true
  }
}

const clientTypes = computed(() => {
  return _clientTypes.filter((type) => {
    // MSSQL/Oracle are EE-only — hidden in CE and in community mode; in a normal EE
    // build they're gated by their paid add-on.
    if (!showEEFeatures.value && [ClientType.MSSQL, ClientType.ORACLE].includes(type.value)) return false

    return (
      ([ClientType.SNOWFLAKE, ClientType.DATABRICKS].includes(type.value) && easterEgg.value) ||
      ![ClientType.SNOWFLAKE, ClientType.DATABRICKS].includes(type.value)
    )
  })
})

const validators = computed(() => {
  let clientValidations: Record<string, any[]> = {
    'dataSource.connection.host': [fieldRequiredValidator()],
    'dataSource.connection.port': [fieldRequiredValidator()],
    'dataSource.connection.user': [fieldRequiredValidator()],
    'dataSource.connection.password': [fieldRequiredValidator()],
  }

  switch (formState.value.dataSource.client) {
    case ClientType.SQLITE:
      clientValidations = {
        'dataSource.connection.connection.filename': [fieldRequiredValidator()],
      }
      break
    case ClientType.SNOWFLAKE:
      clientValidations = {
        'dataSource.connection.account': [fieldRequiredValidator()],
        'dataSource.connection.username': [fieldRequiredValidator()],
        'dataSource.connection.password': [fieldRequiredValidator()],
        'dataSource.connection.warehouse': [fieldRequiredValidator()],
        'dataSource.connection.database': [fieldRequiredValidator()],
        'dataSource.connection.schema': [fieldRequiredValidator()],
      }
      break
    case ClientType.DATABRICKS:
      clientValidations = {
        'dataSource.connection.token': [fieldRequiredValidator()],
        'dataSource.connection.host': [fieldRequiredValidator()],
        'dataSource.connection.path': [fieldRequiredValidator()],
      }
      break
    case ClientType.PG:
      // Schema is optional for PG — an empty value is treated as undefined on
      // submit and the connection uses the DB default (public).
      clientValidations['dataSource.searchPath.0'] = []
      break
  }

  return {
    'title': [
      {
        required: true,
        message: 'Connection name is required',
      },
      baseTitleValidator('general.connection'),
    ],
    'extraParameters': [extraParameterValidator],
    'dataSource.client': [fieldRequiredValidator()],
    ...clientValidations,
  }
})

const { validate, validateInfos } = useForm(formState, validators)

const onClientChange = () => {
  // MSSQL is sold as a paid add-on (FEATURE_MSSQL). The backend enforces it on
  // source create; surface the upgrade prompt here so a blocked user isn't left
  // to hit a 402 after filling the form. Edit mode is exempt — never nag an
  // already-connected MSSQL source.
  if (!isEditMode.value && formState.value.dataSource.client === ClientType.MSSQL && blockMssql.value) {
    showUpgradeToUseMssql({ triggerSource: 'integrations-mssql' })
  }
  // Oracle is sold as a paid add-on (FEATURE_ORACLE), same as MSSQL — surface the
  // upgrade prompt on selection so a blocked user isn't left to hit a 402.
  if (!isEditMode.value && formState.value.dataSource.client === ClientType.ORACLE && blockOracle.value) {
    showUpgradeToUseOracle({ triggerSource: 'integrations-oracle' })
  }
  formState.value.dataSource = { ..._getDefaultConnectionConfig(formState.value.dataSource.client) }
}

// Only the modes that resolve to a distinct connection. `Allowed` is the same
// connection as `Preferred` (pg has no fallback-to-plaintext), and
// `Required-Identity` cannot be told apart from `Required` in a stored config
// — verify-ca and verify-full differ only by `checkServerIdentity`, a function.
const sslModes = [SSLUsage.No, SSLUsage.Preferred, SSLUsage.Required, SSLUsage.RequiredWithCa]

const onSSLModeChange = (mode: SSLUsage) => {
  if (formState.value.dataSource.client !== ClientType.SQLITE) {
    const connection = formState.value.dataSource.connection as DefaultConnection
    const previous: Record<string, any> = (typeof connection.ssl === 'object' && connection.ssl) || {}
    const base = buildSqlAuthSsl({ sslMode: mode })

    if (!base) {
      connection.ssl = undefined
      return
    }

    // Carry the existing material over verbatim rather than through
    // `buildSqlAuthSsl`'s PEM arguments: `ca`/`cert`/`key` may hold a vault
    // reference, and `*FilePath` is resolved server-side at connect time.
    // Neither survives a round trip through plain strings.
    const next: Record<string, any> = { ...previous, ...base }

    // Picking a non-verifying mode is an explicit request not to verify, so a
    // CA left over from a stricter mode must not force verification back on.
    if (mode === SSLUsage.Preferred || mode === SSLUsage.Allowed) {
      delete next.ca
      delete next.caFilePath
    }

    connection.ssl = next
  }
}

const updateSSLUse = (updateActiveIntegrationFormState = false) => {
  if (formState.value.dataSource.client !== ClientType.SQLITE) {
    const connection = formState.value.dataSource.connection as DefaultConnection
    // Derived from the stored config rather than persisted: every mode maps to
    // a distinct `connection.ssl` shape, so the dropdown always shows what the
    // connection actually does.
    formState.value.sslUse = sslModeFromConfig(connection.ssl)

    if (updateActiveIntegrationFormState) {
      activeIntegrationformState.value.sslUse = toRaw(formState.value.sslUse)
      useSslExpansionPanel.value = formState.value.sslUse !== SSLUsage.No ? ['1'] : []
    }
  }
}

const addNewParam = () => {
  formState.value.extraParameters.push({ key: '', value: '' })
}

const removeParam = (index: number) => {
  formState.value.extraParameters.splice(index, 1)
}

const importURL = ref('')
const importURLDlg = ref(false)

const caFileInput = ref<HTMLInputElement>()
const keyFileInput = ref<HTMLInputElement>()
const certFileInput = ref<HTMLInputElement>()

const onFileSelect = (key: CertTypes, el?: HTMLInputElement) => {
  if (!el) return

  readFile(el, (content) => {
    if ('ssl' in formState.value.dataSource.connection && typeof formState.value.dataSource.connection.ssl === 'object')
      formState.value.dataSource.connection.ssl[key] = content ?? ''
    el.value = null
  })
}

// Client certificates authenticate US to the server (mutual TLS), so they
// apply whenever TLS is on — including against an unverified self-signed
// server, a common mTLS setup.
const sslFilesRequired = computed(() => !!formState.value.sslUse && formState.value.sslUse !== SSLUsage.No)

// A server CA only means something once the server is actually being verified.
const sslCaAllowed = computed(() => [SSLUsage.Required, SSLUsage.RequiredWithCa].includes(formState.value.sslUse as SSLUsage))

function getConnectionConfig() {
  const extraParameters = Object.fromEntries(
    new Map(formState.value.extraParameters.filter((object) => object.key?.trim()).map((object) => [object.key, object.value])),
  )

  const connection = {
    ...formState.value.dataSource.connection,
    ...extraParameters,
  }

  connection.ssl = validateAndExtractSSLProp(connection, formState.value.sslUse, formState.value.dataSource.client)
  return connection
}

const focusInvalidInput = () => {
  form.value?.$el.querySelector('.ant-form-item-explain-error')?.parentNode?.parentNode?.querySelector('input')?.focus()
}

// PG/MSSQL schema is optional: an empty searchPath (`['']`, `[]`, …) means "use
// the DB default". Strip it to `undefined` so NEITHER save nor test-connection
// posts a meaningless value — this form bypasses the integration-merge path, and
// knex renders `['']` as `set search_path to ""` and `[]` as `set search_path to`,
// both of which Postgres rejects. Shared so the two call sites can't drift.
const stripEmptySearchPath = <T extends { searchPath?: any }>(config: T): T => {
  if (config && !config.searchPath?.filter?.(Boolean).length) {
    config.searchPath = undefined
  }
  return config
}

const createOrUpdateIntegration = async () => {
  // if it is edit mode and activeIntegration id is not present then return
  if (isEditMode.value && !activeIntegration.value?.id) return

  try {
    await validate()
  } catch (e) {
    focusInvalidInput()
    return
  }

  try {
    creatingSource.value = true

    const connection = getConnectionConfig()

    const config = stripEmptySearchPath({ ...formState.value.dataSource, connection })

    if (!isEditMode.value) {
      await saveIntegration(
        {
          title: formState.value.title,
          type: IntegrationsType.Database,
          sub_type: formState.value.dataSource.client,
          config,
          is_private: formState.value.is_private,
        },
        'create',
        props.loadDatasourceInfo,
        props.baseId,
      )
    } else {
      await updateIntegration(
        {
          id: activeIntegration.value.id,
          title: formState.value.title,
          type: IntegrationsType.Database,
          sub_type: formState.value.dataSource.client,
          config,
          is_private: formState.value.is_private,
        },
        props.baseId,
      )
    }
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    creatingSource.value = false
  }
}

// apply fix to config
function applyConfigFix(fix: any) {
  if (!fix) return

  formState.value.dataSource = {
    ...formState.value.dataSource,
    ...fix,
    connection: {
      ...formState.value.dataSource.connection,
      ...fix.connection,
    },
  }

  // The self-signed fallback rewrites `connection.ssl` to stop verifying the
  // server. Re-derive the mode so a downgraded connection can't be saved while
  // the dropdown still claims verification.
  updateSSLUse()
}

const testConnectionError = ref()

const testConnection = async (retry = 0, initialConfig = null, initialError = null) => {
  try {
    await validate()
  } catch (e: any) {
    if (e?.errorFields?.length) {
      focusInvalidInput()
      return
    }
  }

  $e('a:source:create:extdb:test-connection', [])

  try {
    testingConnection.value = true

    if (formState.value.dataSource.client === ClientType.SQLITE) {
      testSuccess.value = true
      isEnabledSaveChangesBtn.value = true
    } else {
      const connection = getConnectionConfig()

      connection.database = getTestDatabaseName(formState.value.dataSource)!

      const testConnectionConfig = stripEmptySearchPath({
        ...formState.value.dataSource,
        connection,
        // Vault references are resolved for this workspace.
        fk_workspace_id: activeWorkspaceId.value,
        // Lets the server restore a vault secret id masked below owner.
        ...(isEditMode.value && activeIntegration.value?.id ? { fk_edited_integration_id: activeIntegration.value.id } : {}),
      })

      const result = await api.utils.testConnection(testConnectionConfig)

      if (result.code === 0) {
        testSuccess.value = true
        isEnabledSaveChangesBtn.value = true
      } else {
        testSuccess.value = false

        message.error(`${t('msg.error.dbConnectionFailed')} ${result.message}`)
      }
    }
  } catch (e: any) {
    // take a copy of the current config
    const config = initialConfig || JSON.parse(JSON.stringify(formState.value.dataSource))
    await handleConnectionError(e, retry, config, initialError || e)
  } finally {
    testingConnection.value = false
  }
}

const MAX_CONNECTION_RETRIES = 3

async function handleConnectionError(e: any, retry: number, initialConfig: any, initialError: any): Promise<void> {
  if (retry < MAX_CONNECTION_RETRIES) {
    const fix = generateConfigFix(e)
    if (fix) {
      applyConfigFix(fix)
      // Retry the connection after applying the fix
      return testConnection(retry + 1, initialConfig, initialError)
    }
  }

  // If no fix is available, or fix did not resolve the issue
  // then reset to initial state
  formState.value.dataSource = initialConfig || formState.value.dataSource
  testSuccess.value = false
  // extract error message from initial call
  testConnectionError.value = await extractSdkResponseErrorMsg(initialError || e)
}

const handleImportURL = async () => {
  if (!importURL.value || importURL.value === '') return

  const connectionConfig = await api.utils.urlToConfig({ url: importURL.value })

  if (connectionConfig) {
    formState.value.dataSource.client = connectionConfig.client
    formState.value.dataSource.connection = {
      ...connectionConfig.connection,
    }

    // set filename only for sqlite connection
    if (connectionConfig.client === ClientType.SQLITE) {
      formState.value.dataSource.connection.connection = {
        filename: connectionConfig?.connection?.filename || '',
      }
    }
  } else {
    message.error(t('msg.error.invalidURL'))
  }
  importURLDlg.value = false
  updateSSLUse()
}

const customJsonFormState = computed({
  get: () => ({ ...formState.value }),
  set: (value) => {
    if (value && typeof value === 'object') {
      formState.value = { ...defaultFormState(), ...value }
    } else {
      formState.value = defaultFormState(formState.value?.dataSource?.client ? formState.value?.dataSource?.client : undefined)
    }
    updateSSLUse()
  },
})

function checkDifference() {
  const difference = diff(activeIntegrationformState.value, formState.value)

  if (typeof difference === 'object' && Object.keys(difference).length === 1 && difference?.title !== undefined) {
    return false
  }

  return true
}

const handleUpdateUseSslExpannsionPanel = (open: boolean) => {
  if (open) {
    useSslExpansionPanel.value = ['1']
  } else {
    useSslExpansionPanel.value = []
    // reset only on collapse use ssl panel
    formState.value.sslUse = SSLUsage.No
    onSSLModeChange(formState.value.sslUse, {})
  }
}

const handleUpdateAdvancedOptionsExpansionPanel = (open: boolean) => {
  if (open) {
    advancedOptionsExpansionPanel.value = ['1']
    handleAutoScroll(true, 'nc-connection-advanced-options')
  } else {
    advancedOptionsExpansionPanel.value = []
  }
}

let timer: any
function handleAutoScroll(scroll: boolean, className: string) {
  if (scroll) {
    if (timer) {
      clearTimeout(timer)
    }

    nextTick(() => {
      const el = document.querySelector(`.nc-edit-or-add-connection .${className}`)

      if (!el) return

      // wait for transition complete
      timer = setTimeout(() => {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }, 400)
    })
  }
}

const activeIntegrationIcon = computed(() => {
  const activeIntegrationType = isEditMode.value
    ? activeIntegration.value?.sub_type || activeIntegration.value?.config?.client
    : activeIntegration.value?.type

  return integrationsIconMap[activeIntegrationType]
})

const onFocusPassword = () => {
  if (maskedPassword.value) {
    formState.value.dataSource.connection.password = ''
    maskedPassword.value = false
  }
}

const onFocusToken = () => {
  if (maskedToken.value) {
    const connection = formState.value.dataSource.connection as DatabricksConnection
    connection.token = ''
    maskedToken.value = false
  }
}

// reset test status on config change
watch(
  formState,
  () => {
    if (checkDifference()) {
      testSuccess.value = false
      testConnectionError.value = null

      isEnabledSaveChangesBtn.value = false
    } else {
      isEnabledSaveChangesBtn.value = true
    }
  },
  { deep: true },
)

// select and focus title field on load
onMounted(async () => {
  isLoading.value = true

  if (pageMode.value === IntegrationsPageMode.ADD) {
    formState.value.title = await generateUniqueName()
  } else {
    if (!activeIntegration.value) return

    const definedParameters = ['host', 'port', 'user', 'password', 'token', 'database', 'ssl']

    const tempParameters = Object.entries(activeIntegration.value.config.connection)
      .filter(([key]) => !definedParameters.includes(key))
      .map(([key, value]) => ({ key: key as string, value: value as string }))

    formState.value = {
      title: activeIntegration.value.title || '',
      dataSource: activeIntegration.value.config,
      extraParameters: tempParameters,
      sslUse: SSLUsage.No,
      is_private: activeIntegration.value?.is_private,
    }

    // Ensure a schema-aware connection always exposes an (editable) schema field
    // when editing — a stored config with no searchPath would otherwise hide it,
    // leaving no way to set/change the schema on an existing connection.
    if ([ClientType.PG, ClientType.MSSQL].includes(formState.value.dataSource.client) && !formState.value.dataSource.searchPath) {
      formState.value.dataSource.searchPath = ['']
    }

    if (formState.value.dataSource?.connection?.password === null) {
      maskedPassword.value = true
      formState.value.dataSource.connection.password = '*'.repeat(8)
    }

    // The server masks the token as null; the placeholder is restored on save.
    const databricksConnection = formState.value.dataSource?.connection as DatabricksConnection | undefined
    if (databricksConnection?.token === null) {
      maskedToken.value = true
      databricksConnection.token = '*'.repeat(8)
    }

    activeIntegrationformState.value = JSON.parse(JSON.stringify(formState.value))
    updateSSLUse(true)
  }

  nextTick(() => {
    // todo: replace setTimeout and follow better approach
    setTimeout(() => {
      const input = form.value?.$el?.querySelector('input[type=text]')
      input?.setSelectionRange(0, formState.value.title.length)
      input?.focus()
    }, 500)
  })

  isLoading.value = false
})

watch(
  connectionType,
  (v) => {
    formState.value.dataSource.client = v
    onClientChange()
  },
  { immediate: true },
)
</script>

<template>
  <div v-if="activeIntegration" class="h-full flex flex-col">
    <div class="p-4 w-full flex max-md:flex-wrap items-center justify-between gap-3 border-b-1 border-nc-border-gray-medium">
      <div class="flex-1 flex items-center gap-3">
        <NcButton
          v-if="!isEditMode && !isFromIntegrationPage"
          type="text"
          size="small"
          @click="pageMode = IntegrationsPageMode.LIST"
        >
          <GeneralIcon icon="arrowLeft" />
        </NcButton>
        <div
          v-if="activeIntegrationIcon"
          class="h-8 w-8 flex items-center justify-center *:flex-none bg-nc-bg-gray-medium rounded-lg"
        >
          <component :is="activeIntegrationIcon" class="!stroke-transparent w-4 h-4" />
        </div>

        <div class="flex-1 text-base font-bold">{{ activeIntegration?.title }}</div>
      </div>
      <div class="flex items-center gap-3">
        <div class="w-[15px] h-[15px] cursor-pointer" @dblclick="onEasterEgg"></div>
        <NcTooltip v-if="canManageIntegration" :disabled="!testConnectionError">
          <template #title>
            {{ testConnectionError }}
          </template>

          <NcButton
            type="secondary"
            size="small"
            class="nc-extdb-btn-test-connection"
            :class="{ 'pointer-events-none': testSuccess }"
            :loading="testingConnection"
            :disabled="isLoading || maskedPassword || maskedToken"
            icon-position="right"
            @click="testConnection()"
          >
            <template #icon>
              <GeneralIcon v-if="testSuccess" icon="circleCheckSolid" class="!text-green-700 w-4 h-4" />
              <GeneralIcon v-else-if="testConnectionError" icon="alertTriangleSolid" class="!text-red-700 w-4 h-4" />
            </template>

            <span>
              {{ testSuccess ? 'Test successful' : 'Test connection' }}
            </span>
          </NcButton>
        </NcTooltip>

        <NcButton
          v-if="canManageIntegration"
          size="small"
          type="primary"
          :disabled="isDisabledSubmitBtn || isLoading"
          :loading="creatingSource"
          class="nc-extdb-btn-submit"
          @click="createOrUpdateIntegration"
        >
          {{ pageMode === IntegrationsPageMode.ADD ? 'Create connection' : 'Update connection' }}
        </NcButton>
        <NcButton size="small" type="text" @click="vOpen = false">
          <GeneralIcon icon="close" class="text-nc-content-gray-subtle2" />
        </NcButton>
      </div>
    </div>

    <div class="flex-1 min-h-0 flex">
      <div class="nc-edit-or-add-integration-left-panel nc-scrollbar-thin relative">
        <div class="w-full gap-8 max-w-[768px]">
          <div
            class="nc-edit-or-add-connection nc-form-boxes bg-nc-bg-default relative flex flex-col justify-center gap-2 w-full"
          >
            <NcForm
              ref="form"
              :model="formState"
              hide-required-mark
              name="external-base-create-form"
              layout="vertical"
              class="flex flex-col gap-8"
              :class="{ 'nc-form-read-only': !canManageIntegration }"
            >
              <div class="nc-form-section">
                <div class="nc-form-section-title">{{ $t('general.general') }}</div>
                <div class="nc-form-section-body">
                  <NcRow :gutter="24">
                    <NcCol :span="12">
                      <NcFormItem :label="$t('labels.connectionName')" v-bind="validateInfos.title">
                        <NcInput v-model:value="formState.title" />
                      </NcFormItem>
                    </NcCol>
                  </NcRow>
                </div>
              </div>

              <div class="nc-form-section">
                <div class="flex items-center justify-between">
                  <div class="nc-form-section-title">{{ $t('labels.connectionDetailsSection') }}</div>

                  <!-- Use Connection URL -->
                  <NcDropdown
                    v-if="
                      canManageIntegration &&
                      ![ClientType.SQLITE, ClientType.SNOWFLAKE, ClientType.DATABRICKS].includes(formState.dataSource.client)
                    "
                    v-model:visible="importURLDlg"
                    placement="bottomRight"
                  >
                    <NcButton
                      type="text"
                      size="small"
                      class="nc-extdb-btn-import-url !px-2 flex-none -my-1.5 -mr-2"
                      @click.stop="importURLDlg = true"
                    >
                      <div class="flex items-center gap-2">
                        <GeneralIcon icon="ncLink" class="flex-none" />
                        {{ $t('activity.useConnectionUrl') }}
                      </div>
                    </NcButton>
                    <template #overlay>
                      <div class="p-4 w-[448px] flex flex-col gap-3">
                        <div class="text-sm text-nc-content-gray-subtle">
                          {{ $t('msg.info.autoPopulateConnectionFromUrl') }}
                        </div>

                        <NcTextarea
                          :ref="
                            (el) => {
                              el?.$el?.focus()
                            }
                          "
                          v-model:value="importURL"
                          data-openreplay-hidden
                          class="!rounded-lg !min-h-[120px] !max-h-[250px] nc-scrollbar-thin"
                        ></NcTextarea>

                        <div class="flex items-center gap-2 justify-end">
                          <NcButton
                            size="small"
                            type="secondary"
                            @click="
                              () => {
                                importURLDlg = false
                                importURL = ''
                              }
                            "
                          >
                            {{ $t('general.cancel') }}</NcButton
                          >
                          <NcButton size="small" @click="handleImportURL"> {{ $t('general.import') }}</NcButton>
                        </div>
                      </div>
                    </template>
                  </NcDropdown>
                </div>
                <div class="nc-form-section-body">
                  <NcRow v-if="easterEgg" :gutter="24">
                    <NcCol :span="12">
                      <NcFormItem :label="$t('labels.dbType')" v-bind="validateInfos['dataSource.client']">
                        <NcSelect
                          v-model:value="formState.dataSource.client"
                          class="nc-select-shadow nc-extdb-db-type"
                          dropdown-class-name="nc-dropdown-ext-db-type"
                          @change="onClientChange"
                        >
                          <NcSelectOption v-for="client in clientTypes" :key="client.value" :value="client.value"
                            >{{ client.text }}
                          </NcSelectOption>
                        </NcSelect>
                      </NcFormItem>
                    </NcCol>
                  </NcRow>
                  <!-- SQLite File -->
                  <template v-if="formState.dataSource.client === ClientType.SQLITE">
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <NcFormItem
                          :label="$t('labels.sqliteFile')"
                          v-bind="validateInfos['dataSource.connection.connection.filename']"
                        >
                          <NcInput
                            v-model:value="(formState.dataSource.connection as SQLiteConnection).connection.filename"
                            :placeholder="$t('placeholder.enterAbsoluteFilePath')"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                  </template>
                  <template v-else-if="formState.dataSource.client === ClientType.SNOWFLAKE">
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <!-- Account -->
                        <NcFormItem :label="$t('labels.account')" v-bind="validateInfos['dataSource.connection.account']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as SnowflakeConnection).account"
                            class="nc-extdb-host-address"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <!-- Username -->
                        <NcFormItem :label="$t('labels.username')" v-bind="validateInfos['dataSource.connection.username']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as SnowflakeConnection).username"
                            class="nc-extdb-host-user"
                          />
                        </NcFormItem>
                      </NcCol>
                      <NcCol :span="12">
                        <!-- Password -->
                        <NcFormItem
                          :label="$t('labels.password')"
                          class="nc-form-item-connection-password"
                          v-bind="validateInfos['dataSource.connection.password']"
                        >
                          <template #help>
                            <div class="text-xs text-warning mt-1">{{ maskedPasswordHelp }}</div>
                          </template>
                          <NcInputPassword
                            v-model:value="(formState.dataSource.connection as SnowflakeConnection).password"
                            class="nc-extdb-host-password"
                            @focus="onFocusPassword"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <!-- Warehouse -->
                        <NcFormItem :label="$t('labels.warehouse')" v-bind="validateInfos['dataSource.connection.warehouse']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as SnowflakeConnection).warehouse"
                            class="nc-extdb-host-database"
                          />
                        </NcFormItem>
                      </NcCol>
                      <NcCol :span="12">
                        <!-- Database -->
                        <NcFormItem :label="$t('labels.database')" v-bind="validateInfos['dataSource.connection.database']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as SnowflakeConnection).database"
                            class="nc-extdb-host-database"
                            :placeholder="`${$t('labels.database')} ${$t('general.name').toLowerCase()}`"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <!-- Schema -->
                        <NcFormItem :label="$t('labels.schema')" v-bind="validateInfos['dataSource.connection.schema']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as SnowflakeConnection).schema"
                            class="nc-extdb-host-database"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                  </template>

                  <template v-else-if="formState.dataSource.client === ClientType.DATABRICKS">
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <NcFormItem :label="$t('labels.token')" v-bind="validateInfos['dataSource.connection.token']">
                          <template #help>
                            <div class="text-xs text-warning mt-1">{{ maskedTokenHelp }}</div>
                          </template>
                          <NcInput
                            v-model:value="(formState.dataSource.connection as DatabricksConnection).token"
                            class="nc-extdb-host-token"
                            @focus="onFocusToken"
                          />
                        </NcFormItem>
                      </NcCol>
                      <NcCol :span="12">
                        <NcFormItem :label="$t('labels.host')" v-bind="validateInfos['dataSource.connection.host']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as DatabricksConnection).host"
                            class="nc-extdb-host-address"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <NcFormItem :label="$t('labels.path')" v-bind="validateInfos['dataSource.connection.path']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as DatabricksConnection).path"
                            class="nc-extdb-host-path"
                          />
                        </NcFormItem>
                      </NcCol>
                      <NcCol :span="12">
                        <NcFormItem :label="$t('labels.database')" v-bind="validateInfos['dataSource.connection.database']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as DatabricksConnection).database"
                            :placeholder="`${$t('labels.database')} ${$t('general.name').toLowerCase()}`"
                            class="nc-extdb-host-database"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <NcFormItem :label="$t('labels.schema')" v-bind="validateInfos['dataSource.connection.schema']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as DatabricksConnection).schema"
                            class="nc-extdb-host-schema"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                  </template>
                  <template v-else>
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <!-- Host Address -->
                        <NcFormItem :label="$t('labels.hostAddress')" v-bind="validateInfos['dataSource.connection.host']">
                          <NcInput
                            v-model:value="(formState.dataSource.connection as DefaultConnection).host"
                            class="nc-extdb-host-address"
                          />
                        </NcFormItem>
                      </NcCol>
                      <NcCol :span="12">
                        <!-- Port Number -->
                        <NcFormItem
                          :label="$t('labels.port')"
                          class="nc-form-item-connection-port"
                          v-bind="validateInfos['dataSource.connection.port']"
                        >
                          <NcInputNumber
                            v-model:value="(formState.dataSource.connection as DefaultConnection).port"
                            class="!w-full nc-extdb-host-port"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <!-- Username -->
                        <NcFormItem :label="$t('labels.username')" v-bind="validateInfos['dataSource.connection.user']">
                          <NcInput
                            v-if="!isVaultBackedUser"
                            v-model:value="(formState.dataSource.connection as DefaultConnection).user"
                            class="nc-extdb-host-user"
                          />
                          <WorkspaceIntegrationsVaultSecretField
                            v-if="isEeUI && isVaultReferenceablePath(['connection', 'user'])"
                            :value="(formState.dataSource.connection as DefaultConnection).user"
                            field-key="user"
                            :label="$t('labels.username')"
                            @update:value="(value) => setCredential('user', value)"
                            @update:vault-mode="(mode) => (isVaultModeUser = mode)"
                          />
                        </NcFormItem>
                      </NcCol>
                      <NcCol :span="12">
                        <!-- Password -->
                        <NcFormItem :label="$t('labels.password')">
                          <template #help>
                            <div class="text-xs text-warning mt-1">{{ maskedPasswordHelp }}</div>
                          </template>
                          <NcInputPassword
                            v-if="!isVaultBackedPassword"
                            v-model:value="(formState.dataSource.connection as DefaultConnection).password"
                            class="nc-extdb-host-password"
                            @focus="onFocusPassword"
                          />
                          <WorkspaceIntegrationsVaultSecretField
                            v-if="isEeUI && isVaultReferenceablePath(['connection', 'password'])"
                            :value="(formState.dataSource.connection as DefaultConnection).password"
                            field-key="password"
                            :label="$t('labels.password')"
                            @update:value="(value) => setCredential('password', value)"
                            @update:vault-mode="(mode) => (isVaultModePassword = mode)"
                          />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                    <NcRow :gutter="24">
                      <NcCol :span="12">
                        <!-- Database -->
                        <NcFormItem :label="$t('labels.database')" v-bind="validateInfos['dataSource.connection.database']">
                          <!-- Database : create if not exists -->
                          <NcInput
                            v-model:value="formState.dataSource.connection.database"
                            :placeholder="`${$t('labels.database')} ${$t('general.name').toLowerCase()}`"
                            class="nc-extdb-host-database"
                          />
                        </NcFormItem>
                      </NcCol>
                      <NcCol :span="12">
                        <!-- Schema name -->
                        <NcFormItem
                          v-if="
                            [ClientType.PG, ClientType.MSSQL].includes(formState.dataSource.client) &&
                            formState.dataSource.searchPath
                          "
                          :label="$t('labels.schemaName')"
                          v-bind="validateInfos['dataSource.searchPath.0']"
                        >
                          <NcInput v-model:value="formState.dataSource.searchPath[0]" data-testid="nc-extdb-schema-name" />
                        </NcFormItem>
                      </NcCol>
                    </NcRow>

                    <NcRow
                      v-if="
                        ![ClientType.SQLITE, ClientType.SNOWFLAKE, ClientType.DATABRICKS].includes(formState.dataSource.client)
                      "
                      :gutter="24"
                    >
                      <NcCol :span="24">
                        <!-- Extra connection parameters -->
                        <NcFormItem
                          class="nc-form-extra-connectin-parameters mb-2"
                          :label="$t('labels.connectionParameters')"
                          v-bind="validateInfos.extraParameters"
                        >
                          <div class="flex flex-col gap-3">
                            <div v-for="(item, index) of formState.extraParameters" :key="index">
                              <NcRow :gutter="24">
                                <NcCol :span="12"
                                  ><NcInput v-model:value="item.key" :placeholder="$t('placeholder.key')" />
                                </NcCol>
                                <NcCol :span="12">
                                  <div class="flex gap-2">
                                    <NcInput
                                      v-model:value="item.value"
                                      :placeholder="$t('placeholder.value')"
                                      data-openreplay-hidden
                                    />

                                    <NcButton type="text" size="small" @click="removeParam(index)">
                                      <GeneralIcon icon="delete" class="flex-none text-nc-content-gray-muted" />
                                    </NcButton>
                                  </div>
                                </NcCol>
                              </NcRow>
                            </div>

                            <div>
                              <NcButton size="small" type="secondary" @click="addNewParam">
                                <div class="flex items-center gap-1.5">
                                  <GeneralIcon icon="plus" />
                                  {{ $t('general.add') }}
                                </div>
                              </NcButton>
                            </div>
                          </div>
                        </NcFormItem>
                      </NcCol>
                    </NcRow>
                  </template>
                </div>
              </div>

              <template
                v-if="![ClientType.SQLITE, ClientType.SNOWFLAKE, ClientType.DATABRICKS].includes(formState.dataSource.client)"
              >
                <NcDivider />

                <NcCollapse v-model:active-key="useSslExpansionPanel" ghost class="!mt-4">
                  <template #expandIcon="{ isActive }">
                    <NcSwitch :checked="isActive" size="small" @change="handleUpdateUseSslExpannsionPanel($event)" />
                  </template>
                  <NcCollapsePanel key="1" collapsible="disabled">
                    <template #header>
                      <div class="flex pl-3">
                        <div
                          class="nc-form-section-title cursor-pointer"
                          @click="handleUpdateUseSslExpannsionPanel(!useSslExpansionPanel.length)"
                        >
                          {{ $t('labels.useSsl') }}
                        </div>
                      </div>
                    </template>

                    <div class="border-1 border-nc-border-gray-medium rounded-lg p-3">
                      <NcRow :gutter="24">
                        <NcCol :span="12">
                          <NcFormItem :label="$t('labels.sslMode')">
                            <NcSelect
                              v-model:value="formState.sslUse"
                              class="nc-select-shadow"
                              dropdown-class-name="nc-dropdown-ssl-mode"
                              @select="onSSLModeChange"
                            >
                              <NcSelectOption v-for="opt in sslModes" :key="opt" :value="opt">
                                <div class="w-full flex gap-2 items-center">
                                  <div class="flex-1">
                                    {{ opt }}
                                  </div>

                                  <component
                                    :is="iconMap.check"
                                    v-if="formState.sslUse === opt"
                                    id="nc-selected-item-icon"
                                    class="text-primary w-4 h-4"
                                  />
                                </div>
                              </NcSelectOption>
                            </NcSelect>
                          </NcFormItem>
                        </NcCol>
                      </NcRow>

                      <NcRow :gutter="24">
                        <NcCol :span="24">
                          <NcFormItem v-if="sslFilesRequired" :label="$t('labels.sslKeys')" class="!mt-3">
                            <div class="flex gap-2 w-full">
                              <NcTooltip placement="top">
                                <!-- Select .cert file -->
                                <template #title>
                                  <span>{{ $t('tooltip.clientCert') }}</span>
                                </template>

                                <NcButton
                                  size="small"
                                  type="secondary"
                                  :disabled="!sslFilesRequired"
                                  class="shadow !w-[90px]"
                                  @click="certFileInput?.click()"
                                >
                                  {{ $t('labels.clientCert') }}
                                </NcButton>
                              </NcTooltip>

                              <NcTooltip placement="top">
                                <!-- Select .key file -->
                                <template #title>
                                  <span>{{ $t('tooltip.clientKey') }}</span>
                                </template>
                                <NcButton
                                  size="small"
                                  type="secondary"
                                  :disabled="!sslFilesRequired"
                                  class="shadow !w-[90px]"
                                  @click="keyFileInput?.click()"
                                >
                                  {{ $t('labels.clientKey') }}
                                </NcButton>
                              </NcTooltip>

                              <NcTooltip placement="top">
                                <!-- Select CA file -->
                                <template #title>
                                  <span>{{ $t('tooltip.clientCA') }}</span>
                                </template>

                                <NcButton
                                  size="small"
                                  type="secondary"
                                  :disabled="!sslCaAllowed"
                                  class="shadow !w-[90px]"
                                  @click="caFileInput?.click()"
                                >
                                  {{ $t('labels.serverCA') }}
                                </NcButton>
                              </NcTooltip>
                            </div>
                          </NcFormItem>
                        </NcCol>
                      </NcRow>

                      <input
                        ref="caFileInput"
                        type="file"
                        class="!hidden"
                        accept=".ca"
                        @change="onFileSelect(CertTypes.ca, caFileInput)"
                      />

                      <input
                        ref="certFileInput"
                        type="file"
                        class="!hidden"
                        accept=".cert"
                        @change="onFileSelect(CertTypes.cert, certFileInput)"
                      />

                      <input
                        ref="keyFileInput"
                        type="file"
                        class="!hidden"
                        accept=".key"
                        @change="onFileSelect(CertTypes.key, keyFileInput)"
                      />
                    </div>
                  </NcCollapsePanel>
                </NcCollapse>
              </template>

              <!-- Todo: Enable later when we plan to introduce private connection -->
              <!-- <div class="nc-form-section">
                <NcFormItem class="!my-0">
                  <div class="flex items-center gap-3">
                    <NcSwitch v-if="isEeUI" v-model:checked="formState.is_private" size="small" />
                    <NcTooltip v-else>
                      <template #title>
                        <div class="text-center">
                          {{ $t('msg.info.thisFeatureIsOnlyAvailableInEnterpriseEdition') }}
                        </div>
                      </template>

                      <NcSwitch :checked="formState.is_private" disabled size="small" />
                    </NcTooltip>

                    <NcTooltip placement="right" class="cursor-pointer">
                      <template #title>
                        {{ $t('tooltip.privateConnection') }}
                      </template>

                      <div
                        class="nc-form-section-title"
                        @click="isEeUI ? (formState.is_private = !formState.is_private) : undefined"
                      >
                        Private connection
                      </div>
                    </NcTooltip>
                  </div>
                </NcFormItem>
              </div> -->

              <template
                v-if="![ClientType.SQLITE, ClientType.SNOWFLAKE, ClientType.DATABRICKS].includes(formState.dataSource.client)"
              >
                <NcCollapse v-model:active-key="advancedOptionsExpansionPanel" ghost class="nc-connection-advanced-options !mt-4">
                  <template #expandIcon="{ isActive }">
                    <NcButton
                      type="text"
                      size="small"
                      class="!-ml-1.5"
                      @click="handleUpdateAdvancedOptionsExpansionPanel(!advancedOptionsExpansionPanel.length)"
                    >
                      <div class="nc-form-section-title">{{ $t('labels.advancedOptions') }}</div>

                      <GeneralIcon
                        icon="chevronDown"
                        class="ml-2 flex-none cursor-pointer transform transition-transform duration-500"
                        :class="{ '!rotate-180': isActive }"
                      />
                    </NcButton>
                  </template>
                  <NcCollapsePanel key="1" collapsible="disabled">
                    <template #header>
                      <span></span>
                    </template>

                    <div class="flex flex-col gap-2">
                      <div>{{ $t('activity.editConnJson') }}</div>
                      <div class="border-1 border-nc-border-gray-medium !rounded-lg shadow-sm overflow-hidden">
                        <Suspense>
                          <template #default>
                            <MonacoEditor v-model="customJsonFormState" class="nc-connection-json-editor !h-[400px] w-full" />
                          </template>
                          <template #fallback>
                            <MonacoLoading class="h-[400px] w-full" />
                          </template>
                        </Suspense>
                      </div>
                    </div>
                  </NcCollapsePanel>
                </NcCollapse>
              </template>
            </NcForm>

            <div class="mt-10"></div>
          </div>
        </div>
        <general-overlay :model-value="isLoading" inline transition class="">
          <div class="flex items-center justify-center h-full w-full !bg-nc-bg-default/85 z-1000">
            <GeneralLoader size="xlarge" />
          </div>
        </general-overlay>
      </div>
      <div class="nc-edit-or-add-integration-right-panel">
        <template v-if="appInfo.isCloud && !appInfo.isOnPrem">
          <DashboardSettingsDataSourcesInfo varient="new" />
          <NcDivider />
        </template>
        <WorkspaceIntegrationsSupportedDocs />
        <NcDivider />
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
// The form has no `disabled`, so neutralise the controls here.
.nc-form-read-only {
  :deep(.ant-input),
  :deep(.ant-input-affix-wrapper),
  :deep(.ant-input-number),
  :deep(.ant-select),
  :deep(.ant-switch),
  :deep(.nc-connection-json-editor) {
    @apply pointer-events-none opacity-70;
  }
}

:deep(.ant-collapse-header) {
  @apply !-mt-4 !p-0 !flex !items-center !cursor-default *:first:flex;
}
:deep(.ant-collapse-icon-position-right > .ant-collapse-item > .ant-collapse-header .ant-collapse-arrow) {
  @apply !right-0;
}

:deep(.ant-collapse-content-box) {
  @apply !px-0 !pb-0 !pt-3;
}

:deep(.ant-form-item-explain-error) {
  @apply !text-xs;
}

:deep(.ant-form-item) {
  @apply mb-0;
}

:deep(.ant-divider) {
  @apply m-0;
}

:deep(.ant-form-item-with-help .ant-form-item-explain) {
  @apply !min-h-0;
}

:deep(.ant-select .ant-select-selector .ant-select-selection-item) {
  @apply font-normal;
}

.nc-edit-or-add-connection {
  .nc-connection-json-editor {
    @apply min-h-[300px] max-h-[600px];
    resize: vertical;
    overflow-y: auto;
  }

  :deep(.ant-form-item-label > label.ant-form-item-required:after) {
    @apply content-['*'] inline-block text-nc-content-red-medium ml-1;
  }

  :deep(.ant-row:not(.ant-form-item)) {
    @apply !-mx-1.5;
    & > .ant-col {
      @apply !px-1.5;
    }
  }
}
</style>

<style lang="scss"></style>
