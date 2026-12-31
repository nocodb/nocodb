<script setup lang="ts">
const { isUIAllowed } = useRoles()

const { groupingFieldColumn } = useKanbanViewStoreOrThrow()

const isLocked = inject(IsLockedInj, ref(false))

const IsPublic = inject(IsPublicInj, ref(false))

const open = ref(false)

useMenuCloseOnEsc(open)

const handleSubmit = async () => {
  open.value = false
}

provide(IsKanbanInj, ref(true))
</script>

<template>
  <NcDropdown
    bare
    v-if="!IsPublic && isUIAllowed('fieldEdit')"
    v-model:visible="open"
    :trigger="['click']"
    overlay-class-name="nc-dropdown-kanban-add-edit-stack-menu rounded-xl"
  >
    <div class="nc-kanban-btn">
      <NcButton
        type="secondary"
        size="small"
        v-e="['c:kanban:edit-or-add-stack']"
        class="nc-kanban-add-edit-stack-menu-btn nc-toolbar-btn"
        :disabled="isLocked"
      >
        <div class="flex items-center gap-1">
          <component :is="iconMap.edit" v-if="groupingFieldColumn" />
          <component :is="iconMap.plus" v-else />
          <span class="capitalize ml-1 text-sm">
            {{ groupingFieldColumn ? $t('general.edit') : $t('general.add') }}
            {{ $t('general.stack') }}
          </span>
        </div>
      </NcButton>
    </div>
    <template #overlay>
      <div class="nc-edit-or-add-provider-wrapper">
        <LazySmartsheetColumnEditOrAddProvider
          v-if="open"
          :column="groupingFieldColumn"
          @submit="handleSubmit"
          @cancel="open = false"
          @click.stop
          @keydown.stop
        />
      </div>
    </template>
  </NcDropdown>
</template>
