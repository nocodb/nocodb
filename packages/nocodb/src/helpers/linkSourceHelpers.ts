import type { NcContext } from 'nocodb-sdk';
import type { Column, LinkToAnotherRecordColumn } from '~/models';
import { NcError } from '~/helpers/catchError';
import { Source } from '~/models';

/**
 * A link can write outside its own table's source: to the junction, or to the
 * table holding the foreign key. Callers check the table's own source.
 */
export async function assertLinkSourceWritable(
  context: NcContext,
  column: Column,
): Promise<void> {
  const colOptions = await column.getColOptions<LinkToAnotherRecordColumn>();
  if (!colOptions) return;

  const holder = colOptions.fk_mm_model_id
    ? await colOptions.getMMModel()
    : await (await colOptions.getChildColumn())?.getModel();
  if (!holder || holder.source_id === column.source_id) return;

  const source = await Source.get(
    { ...context, base_id: holder.base_id },
    holder.source_id,
  );
  if (source?.is_data_readonly) {
    NcError.get(context).sourceDataReadOnly(source.alias);
  }
}
