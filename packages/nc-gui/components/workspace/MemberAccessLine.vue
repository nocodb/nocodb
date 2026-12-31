<script setup lang="ts">
import { RoleLabels, type WorkspaceUserAccessType } from 'nocodb-sdk'

const props = defineProps<{
  /** `null` when the member has no project or interface role, `undefined` when the server didn't say. */
  access?: WorkspaceUserAccessType | null
  inApps?: boolean
  clickable?: boolean
}>()

const emit = defineEmits<{ (e: 'open'): void }>()

const { t } = useI18n()

const text = computed(() => {
  const { access } = props

  if (!access) return access === null && props.inApps ? t('labels.appAccess.usesAppsOnly') : ''

  const label = t(`objects.roleType.${RoleLabels[access.role]}`)
  const role = access.mixed ? t('labels.memberAccess.roleOrHigher', { role: label }) : label

  return access.scope === 'interface'
    ? t('labels.memberAccess.onInterfaces', { role, count: access.count }, access.count)
    : t('labels.memberAccess.inProjects', { role, count: access.count }, access.count)
})

const isButton = computed(() => !!props.clickable && !!props.access)
</script>

<template>
  <component
    :is="isButton ? 'button' : 'div'"
    v-if="text"
    v-e="isButton ? ['c:workspace:member:billable-detail'] : undefined"
    class="text-xs text-left text-nc-content-gray-muted border-none p-0 bg-transparent"
    :class="{ 'cursor-pointer hover:underline': isButton }"
    :data-testid="access ? 'nc-ws-member-access' : 'nc-ws-member-uses-apps-only'"
    @click="isButton && emit('open')"
  >
    {{ text }}
  </component>
</template>
