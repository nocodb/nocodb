import type { NcContext } from '~/interface/config';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import { extractProps } from '~/helpers/extractProps';
import { CacheGetType, CacheScope, MetaTable } from '~/utils/globals';
import { Column } from '~/models/index';
import { NcError } from '~/helpers/catchError';
import {
  getModelContext,
  setModelContext,
  throwMissingContext,
} from '~/helpers/modelContext';

export default class BarcodeColumn {
  id: string;
  fk_workspace_id?: string;
  base_id?: string;
  fk_column_id: string;
  fk_barcode_value_column_id: string;
  barcode_format: string;
  error: string;

  constructor(data: Partial<BarcodeColumn>) {
    Object.assign(this, data);
  }

  get context(): NcContext {
    const ctx = getModelContext(this);
    if (ctx) return ctx;
    if (this.fk_workspace_id && this.base_id) {
      return {
        workspace_id: this.fk_workspace_id,
        base_id: this.base_id,
      } as NcContext;
    }
    throwMissingContext('BarcodeColumn');
  }

  public static async insert(
    context: NcContext,
    barcodeColumn: Partial<BarcodeColumn>,
    ncMeta = Noco.ncMeta,
  ) {
    const insertObj = extractProps(barcodeColumn, [
      'fk_column_id',
      'fk_barcode_value_column_id',
      'barcode_format',
      'error',
    ]);

    const column = await Column.get(
      context,
      {
        colId: insertObj.fk_column_id,
      },
      ncMeta,
    );

    if (!column) {
      NcError.fieldNotFound(insertObj.fk_column_id);
    }

    await ncMeta.metaInsert2(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_BARCODE,
      insertObj,
    );

    return this.read(context, barcodeColumn.fk_column_id, ncMeta);
  }

  public static async read(
    context: NcContext,
    columnId: string,
    ncMeta = Noco.ncMeta,
    // already read from the cache by `Column.list`
    cached?: Record<string, unknown> | null,
  ) {
    let column =
      columnId &&
      (cached !== undefined
        ? cached
        : await NocoCache.get(
            context,
            `${CacheScope.COL_BARCODE}:${columnId}`,
            CacheGetType.TYPE_OBJECT,
          ));
    if (!column) {
      column = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.COL_BARCODE,
        { fk_column_id: columnId },
      );
      await NocoCache.set(
        context,
        `${CacheScope.COL_BARCODE}:${columnId}`,
        column,
      );
    }

    if (!column) return null;
    const instance = new BarcodeColumn(column);
    setModelContext(instance, context);
    return instance;
  }

  async getValueColumn(ncMeta = Noco.ncMeta) {
    return Column.get(
      this.context,
      {
        colId: this.fk_barcode_value_column_id,
      },
      ncMeta,
    );
  }

  public static async update(
    context: NcContext,
    columnId: string,
    data: Partial<BarcodeColumn>,
    ncMeta = Noco.ncMeta,
  ) {
    const updateObj = extractProps(data, [
      'fk_column_id',
      'fk_barcode_value_column_id',
      'barcode_format',
      'error',
    ]);

    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_BARCODE,
      updateObj,
      {
        fk_column_id: columnId,
      },
    );

    await NocoCache.update(
      context,
      `${CacheScope.COL_BARCODE}:${columnId}`,
      updateObj,
    );
  }
}
