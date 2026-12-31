<script lang="ts">
import { defineComponent } from 'vue'

/** A titled group of `NcSelectOption`. */
export default defineComponent({
  name: 'NcSelectOptGroup',
  isSelectOptGroup: true,
  props: {
    label: { type: null as any, default: undefined },
  },
  setup: () => () => null,
})
</script>
