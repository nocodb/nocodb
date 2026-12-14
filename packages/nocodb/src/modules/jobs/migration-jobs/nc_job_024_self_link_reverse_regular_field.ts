import { Injectable, Logger } from '@nestjs/common';
import { UITypes } from 'nocodb-sdk';
import debug from 'debug';
import type { NcContext } from '~/interface/config';
import { Column, View } from '~/models';
import { MetaTable } from '~/utils/globals';
import Noco from '~/Noco';

/**
 * Self-referential links used to create their reverse field as a system field.
 * New ones are regular fields hidden in views; this turns the existing ones into
 * the same. Views that show system fields keep the field visible, every other
 * view hides it, so nothing changes on screen.
 *
 * Idempotent: a converted field is no longer `system`, so a re-run skips it.
 * Best-effort per field: a failure is logged and skipped.
 */
@Injectable()
export class SelfLinkReverseRegularFieldMigration {
  private readonly debugLog = debug(
    'nc:migration-jobs:self-link-reverse-regular-field',
  );
  private readonly logger = new Logger(
    SelfLinkReverseRegularFieldMigration.name,
  );

  async job() {
    const knex = Noco.ncMeta.knexConnection;

    const rows: Array<{
      id: string;
      fk_model_id: string;
      fk_workspace_id: string;
      base_id: string;
    }> = await knex(`${MetaTable.COLUMNS} as c`)
      .join(`${MetaTable.COL_RELATIONS} as r`, 'r.fk_column_id', 'c.id')
      .whereIn('c.uidt', [UITypes.LinkToAnotherRecord, UITypes.Links])
      .where('c.system', true)
      .whereRaw('?? = ??', ['r.fk_related_model_id', 'c.fk_model_id'])
      .where((qb) => qb.where('c.deleted', false).orWhereNull('c.deleted'))
      .select('c.id', 'c.fk_model_id', 'c.fk_workspace_id', 'c.base_id');

    let converted = 0;

    for (const row of rows) {
      const context: NcContext = {
        workspace_id: row.fk_workspace_id,
        base_id: row.base_id,
      };
      try {
        const views = await View.list(context, row.fk_model_id);
        for (const view of views) {
          if (view.show_system_fields) continue;
          const viewColumn = (await View.getColumns(context, view.id)).find(
            (vc) => vc.fk_column_id === row.id,
          );
          if (!viewColumn?.show) continue;
          // `updateColumn` takes the view column's id, not the field's.
          await View.updateColumn(
            context,
            view.id,
            viewColumn.id,
            { show: false },
            undefined,
            { skipViewCheck: true },
          );
        }
        await Column.updateSystemField(context, row.id, { system: false });
        converted++;
        this.debugLog(`converted ${row.id}`);
      } catch (e) {
        this.logger.warn(
          `Self-link reverse field ${row.id} skipped: ${e?.message}`,
          e?.stack,
        );
      }
    }

    this.logger.log(
      `Self-link reverse fields converted: ${converted} of ${rows.length}.`,
    );

    return true;
  }
}
