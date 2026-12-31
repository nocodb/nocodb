<script lang="ts">
import { defineComponent } from 'vue'

/** One choice of a select. It renders nothing itself: the select reads its props and content. */
export default defineComponent({
  name: 'NcSelectOption',
  isSelectOption: true,
  props: {
    value: { type: null as any, default: undefined },
    label: { type: null as any, default: undefined },
    title: { type: String, default: undefined },
    disabled: Boolean,
  },
  setup: () => () => null,
})
</script>
