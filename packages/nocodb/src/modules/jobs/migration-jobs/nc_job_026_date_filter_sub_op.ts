import { Injectable, Logger } from '@nestjs/common';
import { parseProp, UITypes } from 'nocodb-sdk';
import type { NcContext } from '~/interface/config';
import { Filter } from '~/models';
import Noco from '~/Noco';
import { MetaTable } from '~/utils/globals';

const BATCH_SIZE = 100;

// Sub-ops that need no value of their own: a day to compare with, and a period for `isWithin`.
const DAY_SUB_OPS = [
  'today',
  'tomorrow',
  'yesterday',
  'oneWeekAgo',
  'oneWeekFromNow',
  'oneMonthAgo',
  'oneMonthFromNow',
];
const PERIOD_SUB_OPS = [
  'pastWeek',
  'pastMonth',
  'pastYear',
  'nextWeek',
  'nextMonth',
  'nextYear',
];

// These read neither the value nor the sub-op.
const NULL_CHECK_OPS = [
  'blank',
  'notblank',
  'null',
  'notnull',
  'empty',
  'notempty',
];

const DATE_TYPES = [
  UITypes.Date,
  UITypes.DateTime,
  UITypes.CreatedTime,
  UITypes.LastModifiedTime,
];

type FilterRow = {
  id: string;
  base_id: string;
  fk_workspace_id: string;
  value: string;
  meta: string | null;
};

/**
 * Old date filters kept "today" and the like as the value, which saving now
 * refuses, so copying their view or base fails. Moves it to `comparison_sub_op`.
 * A pair no operator takes (`eq` + `pastWeek`) stays, so it keeps failing out loud.
 * Safe to re-run: a moved filter no longer matches.
 */
@Injectable()
export class DateFilterSubOpMigration {
  private readonly logger = new Logger(DateFilterSubOpMigration.name);

  async job() {
    try {
      let moved = 0;
      let last: FilterRow | undefined;

      for (;;) {
        const rows = await this.oldFilters(last);
        if (!rows.length) break;
        last = rows[rows.length - 1];

        for (const row of rows) {
          if (await this.move(row)) moved++;
        }
      }

      this.logger.log(`Moved ${moved} date filter values to their sub-op`);
      return true;
    } catch (e) {
      this.logger.error(`Migration failed: ${e.message}`, e.stack);
      return false;
    }
  }

  // Keyset pages, so a filter that fails is not read again. Ids repeat across
  // copies of a base, so the key carries base_id, and a column of the filter's own
  // base wins; a cross-base link filter only has one elsewhere in its workspace.
  private async oldFilters(after?: FilterRow): Promise<FilterRow[]> {
    const knex = Noco.ncMeta.knexConnection;
    const query = knex(`${MetaTable.FILTER_EXP} as f`)
      .whereExists((column) =>
        column
          .from(`${MetaTable.COLUMNS} as c`)
          .where('c.id', knex.ref('f.fk_column_id'))
          .whereIn('c.uidt', DATE_TYPES)
          .where((q) =>
            q
              .where('c.base_id', knex.ref('f.base_id'))
              .orWhere((other) =>
                other
                  .where((ws) =>
                    ws
                      .where('c.fk_workspace_id', knex.ref('f.fk_workspace_id'))
                      .orWhereNull('f.fk_workspace_id'),
                  )
                  .whereNotExists((own) =>
                    own
                      .from(`${MetaTable.COLUMNS} as own`)
                      .where('own.id', knex.ref('f.fk_column_id'))
                      .where('own.base_id', knex.ref('f.base_id')),
                  ),
              ),
          ),
      )
      .where((q) =>
        q
          .where((day) =>
            day
              .whereIn('f.value', DAY_SUB_OPS)
              .whereNot('f.comparison_op', 'isWithin'),
          )
          .orWhere((period) =>
            period
              .whereIn('f.value', PERIOD_SUB_OPS)
              .whereIn('f.comparison_op', ['isWithin', ...NULL_CHECK_OPS]),
          ),
      )
      .where((q) =>
        q.whereNull('f.comparison_sub_op').orWhere('f.comparison_sub_op', ''),
      )
      .orderBy(['f.base_id', 'f.id'])
      .limit(BATCH_SIZE)
      .select('f.id', 'f.base_id', 'f.fk_workspace_id', 'f.value', 'f.meta');

    if (after) {
      query.where((q) =>
        q
          .where('f.base_id', '>', after.base_id)
          .orWhere((same) =>
            same.where('f.base_id', after.base_id).where('f.id', '>', after.id),
          ),
      );
    }
    return query;
  }

  private async move(row: FilterRow): Promise<boolean> {
    const context: NcContext = {
      workspace_id: row.fk_workspace_id,
      base_id: row.base_id,
    };
    try {
      await Filter.update(context, row.id, {
        comparison_sub_op: row.value as Filter['comparison_sub_op'],
        value: null,
        // An update without it resets it.
        meta: parseProp(row.meta),
      });
      return true;
    } catch (e) {
      this.logger.error(`Filter ${row.id} not moved: ${e.message}`, e.stack);
      return false;
    }
  }
}
