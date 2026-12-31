<script setup lang="ts">
const { sharedViewMeta, backgroundAndTextColor } = useSharedFormStoreOrThrow()

const route = useRoute()

const router = useRouter()

const shouldRedirect = (to: string) => {
  if (sharedViewMeta.value.surveyMode) {
    if (!to.includes('survey')) {
      navigateTo({
        path: `/nc/form/${route.params.viewId}/survey`,
        query: route.query,
      })
    }
  } else {
    if (to.includes('survey')) {
      navigateTo({
        path: `/nc/form/${route.params.viewId}`,
        query: route.query,
      })
    }
  }
}

shouldRedirect(route.name as string)

// Only within this form: left unscoped it pulled later navigation back to the form.
const removeAfterEach = router.afterEach((to) => {
  if (isSharedFormViewRoute(to)) shouldRedirect(to.name as string)
})

onBeforeUnmount(removeAfterEach)
</script>

<template>
  <div
    class="nc-scrollbar-thin nc-h-screen overflow-y-auto overflow-x-hidden flex flex-col color-transition p-4 lg:p-6 nc-form-view min-h-[600px]"
    :class="{
      '*:!h-auto *:my-auto': sharedViewMeta?.surveyMode,
    }"
    :style="{
      background: backgroundAndTextColor.bgColor,
    }"
  >
    <NuxtPage />
  </div>
</template>

<style lang="scss">
.nc-form-view {
  .nc-data-cell {
    @apply !border-none rounded-none;

    &:focus-within {
      @apply !border-none;
    }
  }

  .nc-input {
    &:not(.layout-list) {
      &:not(:has(.form-attachment-cell.nc-has-attachments)) {
        @apply !bg-nc-bg-default !rounded-lg !border-solid !border-1 !border-nc-border-gray-medium focus-within:!border-nc-border-brand;

        &[data-popup-open] {
          @apply !border-nc-border-brand;
        }
      }
    }
  }

  .nc-cell,
  .nc-virtual-cell {
    @apply bg-nc-bg-default  appearance-none;

    &.nc-cell-checkbox {
      @apply color-transition !border-0;

      > div {
        @apply !pl-3;
      }

      .nc-icon {
        @apply !text-2xl;
      }

      .nc-cell-hover-show {
        opacity: 100 !important;

        div {
          background-color: transparent !important;
        }
      }
    }

    &:not(.nc-cell-checkbox) {
      @apply bg-nc-bg-default;

      &.nc-input {
        @apply w-full h-10;

        &:not(.layout-list) {
          @apply rounded-lg border-solid border-1 border-nc-border-gray-medium focus-within:border-nc-border-brand overflow-hidden;

          &.readonly {
            @apply bg-nc-bg-gray-extralight cursor-not-allowed;

            input,
            textarea {
              @apply !bg-transparent;
            }
          }

          & > div {
            @apply !bg-transparent;
          }
        }
        &.layout-list {
          @apply !h-auto !p-0 !bg-transparent dark:!bg-none;
        }

        .duration-cell-wrapper {
          @apply w-full;

          input {
            @apply !outline-none;

            &::placeholder {
              @apply text-nc-content-gray-muted;
            }
          }
        }

        &:not(.readonly) {
          &:not(.nc-cell-longtext) {
            input,
            textarea,
            &.nc-virtual-cell {
              @apply bg-nc-bg-default disabled:!bg-transparent;
            }
          }
          &.nc-cell-longtext {
            textarea {
              @apply bg-nc-bg-default disabled:!bg-transparent;
            }
          }
        }

        &.nc-cell-longtext {
          @apply p-0 h-auto;
          & > div {
            @apply w-full;
          }
          &.readonly > div {
            @apply px-3 py-1;
          }

          textarea {
            @apply px-3;
          }
        }
        &.nc-cell:not(.nc-cell-longtext) {
          @apply p-2;

          &.nc-cell-phonenumber,
          &.nc-cell-email,
          &.nc-cell-url {
            .nc-cell-field.nc-cell-link-preview {
              @apply px-3;
            }
          }

          &.nc-cell-attachment {
            @apply pl-1;
          }
        }
        &.nc-virtual-cell {
          @apply !pl-3 pr-2 py-1;
        }

        // Every value starts on the same edge as the text inputs
        &.nc-cell-date,
        &.nc-cell-time,
        &.nc-cell-year,
        &.nc-cell-json,
        &.nc-cell-singleselect,
        &.nc-cell-multiselect,
        &.nc-cell-user,
        &.nc-cell-geodata {
          @apply !pl-3;
        }

        &.nc-cell-colour {
          @apply !pl-2.5;
        }

        &.nc-cell-rating {
          @apply !pl-2.5 !pt-2.5;
        }

        &.nc-cell-datetime,
        &.nc-cell-year {
          > div {
            @apply h-full;
          }
        }

        &.nc-cell-json {
          & > div {
            @apply w-full;
          }
        }

        .ant-picker,
        input.nc-cell-field {
          @apply !py-0 !px-1;
        }
        &.nc-cell-currency {
          @apply !py-0 !pl-0 flex items-stretch;

          .nc-currency-code {
            @apply !bg-nc-bg-gray-light;
          }
        }
        &.nc-cell-attachment {
          @apply h-auto;
        }
      }
    }
  }
}

/* dark: fill the input rather than painting it the page colour — same treatment as the
   expanded record and the in-app form view (components/smartsheet/form/FieldBody.vue).
   Covers survey mode too: it renders inside .nc-form-view. */
[theme='dark'] .nc-form-view {
  .nc-input:not(.layout-list):not(.nc-cell-attachment):not(:has(.form-attachment-cell.nc-has-attachments)) {
    background-color: var(--nc-bg-input) !important;
    border-color: var(--nc-border-input);
  }

  // The select's own search field: its box already has the fill
  .nc-input.nc-input input.ant-select-selection-search-input {
    background-color: transparent !important;
  }
}
</style>
