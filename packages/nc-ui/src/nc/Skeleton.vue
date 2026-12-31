<script lang="ts" setup>
import { computed } from 'vue'

/** Placeholder for text while it loads. For one shape use `NcSkeletonInput`, `NcSkeletonAvatar` or `NcSkeletonImage`. */
const props = withDefaults(
  defineProps<{
    /** With `loading` set, the slot is shown once it turns false */
    loading?: boolean
    active?: boolean
    title?: boolean | { width?: string | number }
    paragraph?: boolean | { rows?: number; width?: string | number }
    avatar?: boolean | { size?: 'small' | 'default' | 'large' }
  }>(),
  { loading: undefined, title: true, paragraph: true, avatar: false },
)

const size = (value?: string | number) => (typeof value === 'number' ? `${value}px` : value)

const isLoading = computed(() => props.loading !== false)

const titleWidth = computed(
  () => (typeof props.title === 'object' ? size(props.title.width) : undefined) ?? (props.paragraph ? '38%' : '100%'),
)

const rows = computed(() => (typeof props.paragraph === 'object' ? props.paragraph.rows : undefined) ?? (props.title ? 3 : 2))

const lastRowWidth = computed(() => (typeof props.paragraph === 'object' ? size(props.paragraph.width) : undefined))

const avatarSize = computed(() => (typeof props.avatar === 'object' ? props.avatar.size : undefined))
</script>

<template>
  <div v-if="isLoading" class="ant-skeleton" :class="{ 'ant-skeleton-active': active }" aria-hidden="true">
    <div v-if="avatar" class="ant-skeleton-header">
      <span
        class="ant-skeleton-avatar ant-skeleton-avatar-circle"
        :class="{ 'ant-skeleton-avatar-sm': avatarSize === 'small', 'ant-skeleton-avatar-lg': avatarSize === 'large' }"
      />
    </div>
    <div class="ant-skeleton-content">
      <div v-if="title" class="ant-skeleton-title" :style="{ width: titleWidth }" />
      <ul v-if="paragraph" class="ant-skeleton-paragraph">
        <li v-for="row in rows" :key="row" :style="{ width: row === rows ? lastRowWidth : undefined }" />
      </ul>
    </div>
  </div>
  <slot v-else />
</template>

<style lang="scss">
@mixin bone {
  background: rgb(190 190 190 / 0.2);
}
@layer nc-components {
  :where(.ant-skeleton) {
    @apply table w-full;
  }

  :where(.ant-skeleton-element) {
    @apply inline-block w-auto;
  }

  :where(.ant-skeleton-header) {
    @apply table-cell pr-4 align-top;
  }

  :where(.ant-skeleton-content) {
    @apply table-cell w-full align-top;
  }

  :where(.ant-skeleton-title) {
    @include bone;
    @apply w-full h-4 mt-4 rounded;

    & + .ant-skeleton-paragraph {
      margin-top: 24px;
    }
  }

  :where(.ant-skeleton-paragraph) {
    @apply m-0 p-0 list-none;

    li {
      @include bone;
      @apply w-full h-4 rounded;

      & + li {
        @apply mt-4;
      }

      &:last-child:not(:first-child):not(:nth-child(2)) {
        width: 61%;
      }
    }
  }

  :where(.ant-skeleton-avatar) {
    @include bone;
    @apply inline-block align-top w-8 h-8;
  }

  :where(.ant-skeleton-avatar-circle) {
    @apply rounded-full;
  }

  :where(.ant-skeleton-avatar-sm) {
    @apply w-6 h-6;
  }

  :where(.ant-skeleton-avatar-lg) {
    @apply w-10 h-10;
  }

  :where(.ant-skeleton-input) {
    @include bone;
    @apply inline-block align-top w-full h-8;
  }

  :where(.ant-skeleton-input-sm) {
    @apply h-6;
  }

  :where(.ant-skeleton-input-lg) {
    @apply h-10;
  }

  :where(.ant-skeleton-image) {
    @include bone;
    @apply flex items-center justify-center align-top w-24 h-24;
  }
}

// One quiet pulse; the moving gradient repaints every frame
.ant-skeleton.ant-skeleton-active {
  .ant-skeleton-title,
  .ant-skeleton-paragraph > li,
  .ant-skeleton-avatar,
  .ant-skeleton-input,
  .ant-skeleton-image {
    background: var(--nc-bg-gray-medium);
    animation: nc-skeleton 1.6s ease-in-out infinite;
  }
}

@keyframes nc-skeleton {
  50% {
    opacity: 0.45;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ant-skeleton.ant-skeleton-active * {
    animation: none !important;
  }
}
</style>
