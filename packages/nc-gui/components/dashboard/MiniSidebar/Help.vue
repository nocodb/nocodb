<script lang="ts" setup>
interface ItemType {
  title: string
  icon?: IconMapKey
  e: string
  link: string
  subItems?: ItemType[]
  copyBtn?: boolean
  tooltip?: string
  hidden?: boolean
}

interface CategoryItemType {
  category: string
  items: ItemType[]
  hidden?: boolean
}

const { $e } = useNuxtApp()

const { t } = useI18n()

const { appInfo, isMobileMode } = useGlobal()

// White-label may override the help-menu support email (falls back to NocoDB
// support when unset); the rest of the help menu is unchanged — enterprise
// support/docs continue to route through NocoDB.
const { isWhiteLabelled, config } = useBranding()

const visible = ref(false)

const copyBtnRef = ref()

const helpItems = computed<CategoryItemType[]>(() => {
  const isWl = isWhiteLabelled.value
  const supportEmail = config.value?.supportEmail || ''

  return [
    {
      category: t('general.resources'),
      items: [
        {
          title: t('labels.documentation'),
          icon: 'file',
          e: 'e:nocodb:docs-open',
          link: 'https://nocodb.com/docs/product-docs',
        },
        {
          title: t('labels.apis'),
          icon: 'ncCode',
          e: '',
          link: '',
          subItems: [
            {
              title: t('labels.dataApiV3'),
              e: 'c:nocodb:data-api-v3-open',
              link: 'https://nocodb.com/apis/v3/data',
            },
            {
              title: t('labels.metaApiV3'),
              e: 'c:nocodb:meta-api-v3-open',
              link: 'https://nocodb.com/apis/v3/meta',
            },
            {
              title: t('labels.dataApiV2'),
              e: 'c:nocodb:data-api-open',
              link: 'https://nocodb.com/apis/v2/data',
            },
            {
              title: t('labels.metaApiV2'),
              e: 'c:nocodb:meta-api-open',
              link: 'https://nocodb.com/apis/v2/meta',
            },
          ],
        },
      ],
    },
    {
      category: t('general.community'),
      items: [
        {
          title: t('title.forum'),
          icon: 'ncDiscordForum',
          e: 'c:nocodb:forum-open',
          link: 'https://community.nocodb.com/',
        },
        {
          title: t('general.youtube'),
          icon: 'ncYoutube',
          e: 'c:nocodb:youtube-open',
          link: 'https://www.youtube.com/@nocodb',
        },
        {
          title: 'X',
          icon: 'ncLogoTwitter',
          link: 'https://twitter.com/nocodb',
          e: 'c:nocodb:twitter',
        },
      ],
    },
    {
      category: t('general.contactSupport'),
      items: [
        {
          // White-label may override the support contact; otherwise fall back to
          // NocoDB support — enterprise support routes through NocoDB regardless.
          title: isWl && supportEmail ? supportEmail : 'support@nocodb.com',
          icon: 'ncMail',
          e: 'c:nocodb:contact-us-mail-copy',
          link: '',
          copyBtn: true,
          tooltip: t('labels.clickToCopy'),
        },
      ],
      hidden: !appInfo.value.ee,
    },
    {
      category: t('title.whatsNew'),
      items: [
        {
          title: t('general.changelog'),
          icon: 'ncList',
          e: 'c:nocodb:changelog-open',
          link: 'https://nocodb.com/changelog',
        },
      ],
      hidden: !!isMobileMode.value,
    },
  ]
})

const openUrl = (item: ItemType) => {
  if (item.e) {
    $e(item.e, {
      trigger: 'mini-sidebar',
    })
  }

  if (item.link.startsWith('http')) {
    window.open(selfHostedLink(item.link, 'help', 'help_menu'), '_blank')
  } else if (item.link) {
    openLinkUsingATag(item.link, '_blank')
  }

  if (item.copyBtn && copyBtnRef.value) {
    copyBtnRef.value?.[0]?.copyContent?.(item.title)
  }
}
</script>

<template>
  <NcDropdown
    v-model:visible="visible"
    placement="rightBottom"
    overlay-class-name="!min-w-55 nc-help-menu-dropdown"
    :align="{ offset: [0, 3] }"
  >
    <slot :is-open="visible" />

    <template #overlay>
      <NcMenu variant="small">
        <template v-for="(category, idx) of helpItems" :key="idx">
          <template v-if="!category.hidden">
            <NcDivider v-if="idx !== 0" />
            <NcMenuItemLabel>
              <span class="normal-case">
                {{ category.category }}
              </span>
            </NcMenuItemLabel>

            <template v-for="(item, i) of category.items" :key="i">
              <template v-if="!item.hidden">
                <NcSubMenu v-if="item.subItems" class="py-0" variant="small">
                  <template #title>
                    <GeneralIcon v-if="item.icon" :icon="item.icon" />
                    {{ item.title }}
                  </template>
                  <template v-for="(subItem, j) of item.subItems" :key="j">
                    <NcMenuItem v-if="!subItem.hidden" @click="openUrl(subItem)">
                      <GeneralIcon v-if="subItem.icon" :icon="subItem.icon" />
                      {{ subItem.title }}
                    </NcMenuItem>
                  </template>
                </NcSubMenu>
                <NcTooltip v-else :title="item.tooltip" :disabled="!item.tooltip || isMobileMode" placement="top" hide-on-click>
                  <NcMenuItem @click="openUrl(item)">
                    <GeneralIcon v-if="item.icon" :icon="item.icon" />
                    {{ item.title }}

                    <GeneralCopyButton
                      v-if="item.copyBtn"
                      ref="copyBtnRef"
                      type="text"
                      class="ml-auto !-my-0.5 !text-nc-content-gray-muted hover:!text-nc-content-gray"
                      :content="item.title"
                      :show-toast="false"
                    />
                  </NcMenuItem>
                </NcTooltip>
              </template>
            </template>
          </template>
        </template>
      </NcMenu>
    </template>
  </NcDropdown>
</template>

<style lang="scss">
.nc-help-menu-dropdown.nc-help-menu-dropdown {
  overflow: visible !important;

  &::before {
    content: '';
    position: absolute;
    left: -6px;
    bottom: 13px;
    width: 0;
    height: 0;
    border-top: 7px solid transparent;
    border-bottom: 7px solid transparent;
    border-right: 7px solid var(--nc-border-gray-medium);
  }

  &::after {
    content: '';
    position: absolute;
    left: -5px;
    bottom: 14px;
    width: 0;
    height: 0;
    border-top: 6px solid transparent;
    border-bottom: 6px solid transparent;
    border-right: 6px solid var(--nc-bg-default);
  }
}
</style>
