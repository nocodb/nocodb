import { Injectable, Logger } from '@nestjs/common';
import { parseProp, UITypes } from 'nocodb-sdk';
import debug from 'debug';
import type { NcContext } from '~/interface/config';
import { Column, View } from '~/models';
import { MetaTable } from '~/utils/globals';
import Noco from '~/Noco';

/**
 * Self-referential links used to create their reverse field as a system field.
 * New ones are regular fields marked `meta.self_link_reverse` and hidden in
 * views; this turns the existing ones into the same. Views that show system
 * fields keep the field visible, every other view hides it, so nothing
 * changes on screen.
 *
 * Idempotent: a converted field is no longer `system`, so a re-run skips it.
 * Best-effort per field: a failure is logged and that field stays a system
 * field. The job still completes, so it is not retried.
 */
const BATCH_SIZE = 100;

@Injectable()
export class SelfLinkReverseRegularFieldMigration {
  private readonly debugLog = debug(
    'nc:migration-jobs:self-link-reverse-regular-field',
  );
  private readonly logger = new Logger(
    SelfLinkReverseRegularFieldMigration.name,
  );
  private readonly log = (...msgs: string[]) =>
    this.logger.log(`${msgs.join(' ')}`);

  // System link fields that point back to their own table.
  private legacyReverseFields() {
    return Noco.ncMeta
      .knexConnection(`${MetaTable.COLUMNS} as c`)
      .join(`${MetaTable.COL_RELATIONS} as r`, 'r.fk_column_id', 'c.id')
      .whereIn('c.uidt', [UITypes.LinkToAnotherRecord, UITypes.Links])
      .where('c.system', true)
      .whereRaw('?? = ??', ['r.fk_related_model_id', 'c.fk_model_id'])
      .where((qb) => qb.where('c.deleted', false).orWhereNull('c.deleted'));
  }

  async job() {
    try {
      const totalHrTime = process.hrtime();

      const total = Number(
        (await this.legacyReverseFields().count('* as count').first())?.count ??
          0,
      );
      this.log(`Found ${total} self-link reverse fields to convert`);

      let processed = 0;
      let lastId = '';

      // Keyset pages by column id, so a field that fails (and stays system)
      // is not fetched again.
      for (;;) {
        const rows: Array<{
          id: string;
          fk_model_id: string;
          fk_workspace_id: string;
          base_id: string;
          meta: string | null;
        }> = await this.legacyReverseFields()
          .where('c.id', '>', lastId)
          .orderBy('c.id')
          .limit(BATCH_SIZE)
          .select(
            'c.id',
            'c.fk_model_id',
            'c.fk_workspace_id',
            'c.base_id',
            'c.meta',
          );

        if (!rows.length) break;
        lastId = rows[rows.length - 1].id;

        for (const row of rows) {
          await this.convert(row);
          processed++;
        }

        this.log(`Processed ${processed} of ${total} fields`);
      }

      const [seconds] = process.hrtime(totalHrTime);
      this.log(`Migration job completed in ${seconds}s`);
      return true;
    } catch (error) {
      this.logger.error(`Migration failed: ${error.message}`, error.stack);
      return false;
    }
  }

  private async convert(row: {
    id: string;
    fk_model_id: string;
    fk_workspace_id: string;
    base_id: string;
    meta: string | null;
  }) {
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
      // Marker first: the field is only reselected while it is still system.
      await Column.updateMeta(context, {
        colId: row.id,
        meta: { ...parseProp(row.meta), self_link_reverse: true },
      });
      await Column.markAsSystemField(context, row.id, false);
      await View.clearSingleQueryCache(context, row.fk_model_id);
      this.debugLog(`converted ${row.id}`);
    } catch (e) {
      this.logger.error(
        `Error processing field ${row.id}: ${e.message}`,
        e.stack,
      );
    }
  }
}
