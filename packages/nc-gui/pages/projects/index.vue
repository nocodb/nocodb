<script lang="ts" setup>
import type { BaseType } from 'nocodb-sdk'
import { useI18n } from 'vue-i18n'
import MaterialSymbolsFormatListBulletedRounded from '~icons/material-symbols/format-list-bulleted-rounded'
import MaterialSymbolsGridView from '~icons/material-symbols/grid-view'
import MdiFolderOutline from '~icons/mdi/folder-outline'

const { t } = useI18n()

const { showWarningModal } = useNcConfirmModal()

const navDrawerOptions = [
  {
    title: 'My NocoDB',
    icon: MdiFolderOutline,
  },
  /* todo: implement the api and bring back the options below
   {
    title: "Shared with me",
    icon: MdiAccountGroup
  },
  {
    title: "Recent",
    icon: MdiClockOutline
  },
  {
    title: "Starred",
    icon: MdiStar
  } */
]

const route = useRoute()

const { $api } = useNuxtApp()

const response = await $api.base.list({})
const bases = ref(response.list)
const activePage = ref(navDrawerOptions[0].title)
const deleteProject = (base: BaseType) => {
  showWarningModal({
    title: t('msg.info.deleteProject'),
    content: 'Some descriptions',
    okText: t('general.delete'),
    okProps: { type: 'danger' },
    showCancelBtn: true,
    maskClosable: false,
    async okCallback() {
      try {
        await $api.base.delete(base.id as string)
        bases.value.splice(bases.value.indexOf(base), 1)
      } catch (e: any) {
        message.error(await extractSdkResponseErrorMsg(e))
      }
    },
  })
}
</script>

<template>
  <div>
    <NuxtLayout>
      <template #sidebar>
        <div class="flex flex-col h-full">
          <div class="flex p-4">
            <v-menu class="select-none">
              <template #activator="{ props }">
                <div
                  class="color-transition hover:bg-nc-bg-gray-light mr-auto select-none flex items-center gap-2 leading-8 cursor-pointer rounded-full border-1 border-nc-border-gray-dark px-5 py-2 shadow text-lg font-semibold"
                  @click="props.onClick"
                >
                  <component :is="iconMap.plus" class="text-primary text-2xl" />
                  {{ $t('title.newProj') }}
                </div>
              </template>

              <v-list
                class="!py-0 flex flex-col bg-nc-bg-default rounded-lg shadow-md border-1 border-nc-border-gray-dark mt-2 ml-2"
              >
                <div class="cursor-pointer hover:bg-nc-bg-gray-medium flex items-center p-2" @click="navigateTo('/base/create')">
                  <component :is="iconMap.plus" class="col-span-2 mr-1 mt-[1px] text-primary text-[18px]" />
                  <div class="col-span-10 text-sm">{{ $t('activity.createProject') }}</div>
                </div>
                <div
                  class="cursor-pointer hover:bg-nc-bg-gray-medium flex items-center p-2"
                  @click="navigateTo('/base/create-external')"
                >
                  <component :is="iconMap.database" class="col-span-2 mr-1 mt-[1px] text-nc-content-green-medium text-[18px]" />
                  <div class="col-span-10 text-sm" v-html="$t('activity.createProjectExtended.extDB')" />
                </div>
              </v-list>
            </v-menu>
          </div>

          <NcMenu class="flex-1 border-0">
            <NcMenuItem
              v-for="(option, index) in navDrawerOptions"
              :key="index"
              :m-key="index"
              class="!rounded-r-lg"
              @click="activePage = option.title"
            >
              <div class="flex items-center gap-4">
                <component :is="option.icon" />

                <span class="font-semibold">
                  {{ option.title }}
                </span>
              </div>
            </NcMenuItem>
          </NcMenu>

          <general-social />

          <general-sponsors :nav="true" />
        </div>
      </template>

      <div class="flex-1 mb-12">
        <div class="flex">
          <div class="flex-1 text-2xl md:text-4xl font-bold text-nc-content-gray-muted p-4">
            {{ activePage }}
          </div>

          <div class="self-end flex text-4xl mb-1">
            <MaterialSymbolsGridView
              :class="route.name === 'index-index' ? '!text-primary' : ''"
              class="cursor-pointer p-2 hover:bg-nc-bg-gray-dark/50 rounded-full"
              @click="navigateTo('/')"
            />
            <MaterialSymbolsFormatListBulletedRounded
              :class="route.name === 'index-index-list' ? '!text-primary' : ''"
              class="cursor-pointer p-2 hover:bg-nc-bg-gray-dark/50 rounded-full"
              @click="navigateTo('/list')"
            />
          </div>
        </div>

        <NcDivider class="!mt-6 !mb-4 lg:!mb-8" />

        <NuxtPage :bases="bases" @delete-base="deleteProject" />
      </div>
    </NuxtLayout>
  </div>
</template>
