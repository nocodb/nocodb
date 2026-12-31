import {
  AllowedColumnTypesForQrAndBarcodes,
  enumColors,
  isAIPromptCol,
  isLinksOrLTAR,
  LinksVersion,
  LongTextAiMetaProp,
  parseProp,
  RelationTypes,
  SqlUiFactory,
  UITypes,
  validateFormulaAndExtractTreeWithType,
} from 'nocodb-sdk';
import { Logger } from '@nestjs/common';
import type { MetaService } from 'src/meta/meta.service';
import type { ColumnReqType, ColumnType } from 'nocodb-sdk';
import type { ColumnInternalMeta } from '~/types/column-internal-meta';
import { NcContext } from '~/interface/config';
import FormulaColumn from '~/models/FormulaColumn';
import LinkToAnotherRecordColumn from '~/models/LinkToAnotherRecordColumn';
import LookupColumn from '~/models/LookupColumn';
import RollupColumn from '~/models/RollupColumn';
import SelectOption from '~/models/SelectOption';
import Model from '~/models/Model';
import View from '~/models/View';
import Filter from '~/models/Filter';
import QrCodeColumn from '~/models/QrCodeColumn';
import BarcodeColumn from '~/models/BarcodeColumn';
import AIColumn from '~/models/AIColumn';
import { ButtonColumn, FileReference, LinksColumn, Source } from '~/models';
import { extractProps } from '~/helpers/extractProps';
import { NcError } from '~/helpers/catchError';
import addFormulaErrorIfMissingColumn from '~/helpers/addFormulaErrorIfMissingColumn';
import Noco from '~/Noco';
import {
  CacheDelDirection,
  CacheGetType,
  CacheScope,
  MetaTable,
} from '~/utils/globals';
import NocoCache from '~/cache/NocoCache';
import {
  parseMetaProp,
  prepareForDb,
  prepareForResponse,
  stringifyMetaProp,
} from '~/utils/modelUtils';
import {
  getFormulasReferredTheColumn,
  getFormulasReferringColumnViaPath,
} from '~/helpers/formulaHelpers';
import { invalidateBaseSchema } from '~/helpers/scriptHelper';
import {
  clearSingleQueryCacheForColumnReferences,
  clearSingleQueryCacheForReferencingModels,
  clearSingleQueryCacheForRenamedColumnReferences,
} from '~/helpers/singleQueryCacheInvalidator';
import { NcCache } from '~/decorators/nc-cache.decorator';
import {
  validateColumnInternalMeta,
  withAttachmentCleanupMark,
} from '~/types/column-internal-meta';
import { getReplay, isReplay } from '~/helpers/replayScope';
import {
  getModelContext,
  setModelContext,
  throwMissingContext,
} from '~/helpers/modelContext';

const selectColors = enumColors.light;

const logger = new Logger('Column');

const COLUMN_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** A column's options as `Column.list` read them from the cache: a key's value, or a select's list. */
type CachedColOptions =
  | { value: Record<string, unknown> | null }
  | { list: { list: any[]; isNoneList: boolean } };

// The cache key scope of each type whose options are one key (AI long text too).
const COL_OPTIONS_SCOPE: Partial<Record<UITypes, CacheScope>> = {
  [UITypes.Lookup]: CacheScope.COL_LOOKUP,
  [UITypes.Rollup]: CacheScope.COL_ROLLUP,
  [UITypes.LinkToAnotherRecord]: CacheScope.COL_RELATION,
  [UITypes.Links]: CacheScope.COL_RELATION,
  [UITypes.Formula]: CacheScope.COL_FORMULA,
  [UITypes.Button]: CacheScope.COL_BUTTON,
  [UITypes.QrCode]: CacheScope.COL_QRCODE,
  [UITypes.Barcode]: CacheScope.COL_BARCODE,
};

const requiredColumnsToRecreate = {
  [UITypes.LinkToAnotherRecord]: [
    'type',
    'fk_child_column_id',
    'fk_parent_column_id',
    'fk_related_model_id',
  ],
  [UITypes.Links]: [
    'type',
    'fk_child_column_id',
    'fk_parent_column_id',
    'fk_related_model_id',
  ],
  [UITypes.Rollup]: ['fk_relation_column_id', 'fk_rollup_column_id'],
  [UITypes.Lookup]: ['fk_relation_column_id', 'fk_lookup_column_id'],
  [UITypes.QrCode]: ['fk_qr_value_column_id'],
  [UITypes.Barcode]: ['fk_barcode_value_column_id'],
  [UITypes.Button]: ['type', 'label'],
  [UITypes.Formula]: ['formula'],
};

export default class Column<T = any> implements ColumnType {
  public fk_model_id: string;
  public fk_workspace_id?: string;
  public base_id: string;
  public source_id: string;

  public column_name: string;
  public title: string;
  public description: string;

  public uidt: UITypes;
  public dt: string;
  public np: string;
  public ns: string;
  public clen: string;
  public cop: string;
  public pk: boolean;
  public pv: boolean;
  public rqd: boolean;
  public un: boolean;
  public ct: string;
  public ai: boolean;
  public unique: boolean;
  public cdf: string;
  public cc: string;
  public csn: string;
  public dtx: string;
  public dtxp: string;
  public dtxs: string;
  public au: boolean;
  public system: boolean;

  public colOptions: T;
  public model: Model;
  public error?: string | null;

  public order: number;

  public validate: any;
  public meta: any;
  public internal_meta?: ColumnInternalMeta;

  // tracked-field set of a field-tracking LMT/LMB column — persisted as
  // column→column edges in nc_dependency_tracker and hydrated on demand
  // (LmtTrackedField.hydrateColumns), mirroring hook.trigger_fields
  public tracked_field_ids?: string[];

  public asId?: string;

  public deleted?: boolean;
  public readonly?: boolean;

  // we create custom index when custom link created using the column
  public custom_index_name?: boolean;

  get context(): NcContext {
    const ctx = getModelContext(this);
    if (ctx) return ctx;
    if (this.fk_workspace_id && this.base_id) {
      return {
        workspace_id: this.fk_workspace_id,
        base_id: this.base_id,
      } as NcContext;
    }
    throwMissingContext('Column');
  }

  constructor(data: Partial<(ColumnType & { asId?: string }) | Column>) {
    Object.assign(this, data);
  }

  public async getModel(ncMeta = Noco.ncMeta): Promise<Model> {
    return Model.get(this.context, this.fk_model_id, false, ncMeta);
  }

  public static async insert<T>(
    context: NcContext,
    column: Partial<T> & {
      source_id?: string;
      [key: string]: any;
      fk_model_id: string;
      uidt: UITypes | string;
      view_id?: string;
      /** A self-link's reverse field: marked in meta and hidden in views. */
      self_link_reverse?: boolean;
    } & Pick<ColumnReqType, 'column_order'>,
    ncMeta = Noco.ncMeta,
  ) {
    if (!column.fk_model_id) NcError.badRequest('Missing model id');

    // TODO: fix type
    const insertObj = extractProps(column as any, [
      'id',
      'fk_model_id',
      'column_name',
      'title',
      'uidt',
      'dt',
      'np',
      'ns',
      'clen',
      'cop',
      'pk',
      'rqd',
      'un',
      'ct',
      'ai',
      'unique',
      'cdf',
      'cc',
      'csn',
      'dtx',
      'dtxp',
      'dtxs',
      'au',
      'pv',
      'order',
      'base_id',
      'source_id',
      'system',
      'meta',
      'internal_meta', // Internal field for constraint metadata (not exposed via API)
      'virtual',
      'description',
      'readonly',
    ]);

    // Column ids become SQL aliases and JSON keys; only accept the generated charset.
    if (
      insertObj.id &&
      !(
        typeof insertObj.id === 'string' && COLUMN_ID_PATTERN.test(insertObj.id)
      )
    ) {
      NcError.get(context).invalidRequestBody('Invalid column id');
    }

    if (!insertObj.column_name) {
      insertObj.column_name = column.cn;
    }

    if (!insertObj.title) {
      insertObj.title = column._cn;
    }

    if (column.self_link_reverse) {
      insertObj.meta = {
        ...parseProp(insertObj.meta),
        self_link_reverse: true,
      };
    }

    if (insertObj.meta && typeof insertObj.meta === 'object') {
      insertObj.meta = JSON.stringify(insertObj.meta);
    }

    if (insertObj.internal_meta) {
      insertObj.internal_meta = withAttachmentCleanupMark(
        insertObj.internal_meta,
        false,
      );
    }

    if (
      insertObj.internal_meta &&
      typeof insertObj.internal_meta === 'object'
    ) {
      // Validate internal_meta structure before stringifying
      validateColumnInternalMeta(insertObj.internal_meta);
      insertObj.internal_meta = JSON.stringify(insertObj.internal_meta);
    }

    insertObj.order =
      column.order ??
      (await ncMeta.metaGetNextOrder(MetaTable.COLUMNS, {
        fk_model_id: column.fk_model_id,
      }));

    if (column.validate) {
      if (typeof column.validate === 'string')
        insertObj.validate = column.validate;
      else insertObj.validate = JSON.stringify(column.validate);
    }

    if (!column.source_id) {
      const model = await Model.getByIdOrName(
        context,
        { id: column.fk_model_id },
        ncMeta,
      );
      insertObj.source_id = model.source_id;
    }

    // Fallback to SingleLineText if no UI Datatype is provided
    if (!column.uidt) {
      if (column.dt) {
        const source = await Source.get(
          context,
          column.source_id || insertObj.source_id,
        );
        const sqlUi = SqlUiFactory.create(await source.getConnectionConfig());
        insertObj.uidt =
          sqlUi.getUIType(column as ColumnType) || UITypes.SingleLineText;
      } else {
        insertObj.uidt = UITypes.SingleLineText;
      }
    }

    // Relation row first: these writes are not atomic, and an interruption must
    // not leave a live link column whose colOptions is null.
    const relationFirst = isLinksOrLTAR(column.uidt);
    if (relationFirst) {
      insertObj.id ||= await ncMeta.genNanoid(MetaTable.COLUMNS);
      await this.insertColOption(context, column, insertObj.id, ncMeta);
    }

    const row = await ncMeta.metaInsert2(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      insertObj,
    );

    const col = await this.get(context, { colId: row.id }, ncMeta);

    await NocoCache.appendToList(
      context,
      CacheScope.COLUMN,
      [column.fk_model_id],
      `${CacheScope.COLUMN}:${row.id}`,
    );

    if (!relationFirst) {
      await this.insertColOption(context, column, row.id, ncMeta);
    }

    await View.insertColumnToAllViews(
      context,
      {
        fk_column_id: row.id,
        fk_model_id: column.fk_model_id,
        column_show: {
          show:
            column.uidt === UITypes.LinkToAnotherRecord ||
            (column.uidt === UITypes.Links &&
              column.type === 'mm' &&
              !column.view_id)
              ? false
              : !column.view_id,
          view_id: column.view_id,
        },
        column_order: column.column_order,
        hide_in_all_views: !!column.self_link_reverse,
      },
      ncMeta,
    );

    if (insertObj.pv === true) {
      await Model.updatePrimaryColumn(
        context,
        column.fk_model_id,
        row.id,
        ncMeta,
      ).catch((e) => {
        logger.error(
          `Failed to update primary column for model ${column.fk_model_id}: ${e?.message}`,
        );
      });
    }

    await View.clearSingleQueryCache(context, column.fk_model_id, null, ncMeta);

    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });

    return col;
  }

  private static async insertColOption<T>(
    context,
    column: Partial<T> & { source_id?: string; [p: string]: any },
    colId,
    ncMeta = Noco.ncMeta,
  ) {
    switch (column.uidt || column.ui_data_type) {
      case UITypes.Lookup: {
        // LookupColumn.insert()
        await LookupColumn.insert(
          context,
          {
            fk_column_id: colId,
            fk_relation_column_id: column.fk_relation_column_id,
            fk_lookup_column_id: column.fk_lookup_column_id,
            error: column.error,
          },
          ncMeta,
        );
        break;
      }
      case UITypes.Rollup: {
        await RollupColumn.insert(
          context,
          {
            fk_column_id: colId,
            fk_relation_column_id: column.fk_relation_column_id,
            fk_rollup_column_id: column.fk_rollup_column_id,
            rollup_function: column.rollup_function,
            rollup_formula: column.rollup_formula,
            parsed_tree: column.parsed_tree,
            error: column.error,
          },
          ncMeta,
        );
        break;
      }
      case UITypes.Links:
      case UITypes.LinkToAnotherRecord: {
        // V1 heuristic: hm/bt/oo without junction table are V1
        // V2 types (om, mo) or anything with junction table uses caller version or defaults to V2
        const isV1Heuristic =
          !column.fk_mm_model_id &&
          ([RelationTypes.HAS_MANY, RelationTypes.BELONGS_TO].includes(
            column.type,
          ) ||
            column.type === RelationTypes.ONE_TO_ONE);

        const version: number = isV1Heuristic
          ? LinksVersion.V1
          : column.version ?? LinksVersion.V2;

        await LinkToAnotherRecordColumn.insert(
          context,
          {
            fk_column_id: colId,

            // ref_db_alias
            type: column.type,
            // db_type:

            fk_child_column_id: column.fk_child_column_id,
            fk_parent_column_id: column.fk_parent_column_id,

            fk_target_view_id: column.fk_target_view_id,
            fk_display_value_column_id: column.fk_display_value_column_id,
            fk_mm_model_id: column.fk_mm_model_id,
            fk_mm_child_column_id: column.fk_mm_child_column_id,
            fk_mm_parent_column_id: column.fk_mm_parent_column_id,
            fk_mm_child_order_column_id: column.fk_mm_child_order_column_id,
            fk_mm_parent_order_column_id: column.fk_mm_parent_order_column_id,

            // cross base link props
            fk_related_base_id: column.fk_related_base_id,
            fk_mm_base_id: column.fk_mm_base_id,
            fk_related_source_id: column.fk_related_source_id,
            fk_mm_source_id: column.fk_mm_source_id,

            ur: column.ur,
            dr: column.dr,

            fk_index_name: column.fk_index_name,
            fk_related_model_id: column.fk_related_model_id,

            virtual: column.virtual,
            version,
          },
          ncMeta,
        );
        break;
      }
      case UITypes.QrCode: {
        await QrCodeColumn.insert(
          context,
          {
            fk_column_id: colId,
            fk_qr_value_column_id: column.fk_qr_value_column_id,
            error: column.error,
          },
          ncMeta,
        );
        break;
      }
      case UITypes.Barcode: {
        await BarcodeColumn.insert(
          context,
          {
            fk_column_id: colId,
            fk_barcode_value_column_id: column.fk_barcode_value_column_id,
            barcode_format: column.barcode_format,
            error: column.error,
          },
          ncMeta,
        );
        break;
      }
      case UITypes.Button: {
        await ButtonColumn.insert(context, {
          fk_column_id: colId,
          formula: column?.formula,
          formula_raw: column?.formula_raw,
          parsed_tree: column?.parsed_tree,
          error: column?.error,
          icon: column?.icon,
          type: column.type,
          theme: column.theme,
          color: column.color,
          fk_webhook_id: column?.fk_webhook_id,
          fk_script_id: column?.fk_script_id,
          fk_workflow_id: column?.fk_workflow_id,
          label: column.label,
          fk_integration_id: column.fk_integration_id,
          model: column.model,
          output_column_ids: column.output_column_ids,
          filters: column.filters,
        });

        break;
      }
      case UITypes.Formula: {
        await FormulaColumn.insert(
          context,
          {
            error: column.error,
            fk_column_id: colId,
            formula: column.formula,
            formula_raw: column.formula_raw,
            parsed_tree: column.parsed_tree,
          },
          ncMeta,
        );
        break;
      }
      case UITypes.MultiSelect: {
        if (!column.colOptions?.options) {
          const bulkOptions = [];
          for (const [i, option] of column.dtxp?.split(',').entries() ||
            [].entries()) {
            bulkOptions.push({
              fk_column_id: colId,
              title: option.replace(/^'/, '').replace(/'$/, ''),
              order: i + 1,
              color: selectColors[i % selectColors.length],
            });
          }
          await SelectOption.bulkInsert(context, bulkOptions, ncMeta);
        } else {
          const bulkOptions = [];
          for (const [i, option] of column.colOptions.options.entries() ||
            [].entries()) {
            // Trim end of enum/set
            if (column.dt === 'enum' || column.dt === 'set') {
              option.title = option.title.trimEnd();
            }
            bulkOptions.push({
              color: selectColors[i % selectColors.length], // in case color is not provided
              ...option,
              fk_column_id: colId,
              order: i + 1,
            });
          }

          await SelectOption.bulkInsert(context, bulkOptions, ncMeta);
        }
        break;
      }
      case UITypes.SingleSelect: {
        if (!column.colOptions?.options) {
          const bulkOptions = [];
          for (const [i, option] of column.dtxp?.split(',').entries() ||
            [].entries()) {
            bulkOptions.push({
              fk_column_id: colId,
              title: option.replace(/^'/, '').replace(/'$/, ''),
              order: i + 1,
              color: selectColors[i % selectColors.length],
            });
          }
          await SelectOption.bulkInsert(context, bulkOptions, ncMeta);
        } else {
          const bulkOptions = [];
          for (const [i, option] of column.colOptions.options.entries() ||
            [].entries()) {
            // Trim end of enum/set
            if (column.dt === 'enum' || column.dt === 'set') {
              option.title = option.title.trimEnd();
            }
            bulkOptions.push({
              color: selectColors[i % selectColors.length], // in case color is not provided
              ...option,
              fk_column_id: colId,
              order: i + 1,
            });
          }
          await SelectOption.bulkInsert(context, bulkOptions, ncMeta);
        }
        break;
      }
      case UITypes.LongText: {
        if (column.meta?.[LongTextAiMetaProp] === true) {
          await AIColumn.insert(
            context,
            {
              fk_model_id: column.fk_model_id,
              fk_column_id: colId,
              fk_integration_id: column.fk_integration_id,
              model: column.model,
              prompt: column.prompt,
              prompt_raw: column.prompt_raw,
              error: column.error,
            },
            ncMeta,
          );
        }
        break;
      }

      /*  default:
        {
          await ncMeta.metaInsert2(
            context.workspace_id,
            context.base_id,
            'nc_col_props_v2',
            {
              column_id: model.column_id,

              cn: model.cn,
              // todo: decide type
              uidt: model.uidt,
              dt: model.dt,
              np: model.np,
              ns: model.ns,
              clen: model.clen,
              cop: model.cop,
              pk: model.pk,
              rqd: model.rqd,
              un: model.un,
              ct: model.ct,
              ai: model.ai,
              unique: model.unique,
              ctf: model.ctf,
              cc: model.cc,
              csn: model.csn,
              dtx: model.dtx,
              dtxp: model.dtxp,
              dtxs: model.dtxs,
              au: model.au
            }
          );
          if (
            model.uidt === UITypes.MultiSelect ||
            model.uidt === UITypes.SingleSelect
          ) {
            for (const option of model.dtxp.split(','))
              await ncMeta.metaInsert2(
                context.workspace_id,
                context.base_id,
                MetaTable.COL_SELECT_OPTIONS',
                {
                  column_id: colId,
                  name: option
                }
              );
          }
        }
        break;*/
    }
  }

  /**
   * Clears the stored trees of every formula/button that reads `column`,
   * directly or through other formulas of the table, then re-derives the
   * formulas in dependency order so none is typed from a cleared tree. Then
   * does the same in other tables that read any of them, through a
   * `{Link}.{Field}` path or a lookup.
   */
  static async resetDependentFormulaTrees(
    context: NcContext,
    column: Column,
    ncMeta = Noco.ncMeta,
    // every column handled in this update, across tables
    visited = new Set<string>([column.id]),
  ) {
    const columns = await Column.list(
      context,
      { fk_model_id: column.fk_model_id },
      ncMeta,
    );
    const dependents = new Map<string, Column>();
    // dependent id -> the walked columns it reads
    const reads = new Map<string, Set<string>>();
    const queue = [column];
    while (queue.length) {
      const current = queue.shift();
      for (const dep of await getFormulasReferredTheColumn(
        context,
        { column: current, columns },
        ncMeta,
      )) {
        if (dep.id === column.id) continue;
        if (!reads.has(dep.id)) reads.set(dep.id, new Set());
        reads.get(dep.id).add(current.id);
        if (dependents.has(dep.id) || visited.has(dep.id)) continue;
        dependents.set(dep.id, dep);
        queue.push(dep);
      }
    }
    for (const id of dependents.keys()) visited.add(id);

    for (const dep of dependents.values()) {
      await (dep.uidt === UITypes.Button ? ButtonColumn : FormulaColumn).update(
        context,
        dep.id,
        { parsed_tree: null },
        ncMeta,
      );
      // the validator reads the in-memory options of `columns`
      await dep.getColOptions(ncMeta);
    }
    await columns.find((c) => c.id === column.id)?.getColOptions(ncMeta);

    const source = await Column.formulaSource(context, column, ncMeta);
    // buttons are only cleared: nothing reads their type
    const done = new Set([
      column.id,
      ...[...dependents.values()]
        .filter((c) => c.uidt !== UITypes.Formula)
        .map((c) => c.id),
    ]);
    let pending = [...dependents.values()].filter(
      (c) => c.uidt === UITypes.Formula,
    );
    while (pending.length) {
      const ready = pending.filter((c) =>
        [...reads.get(c.id)].every((id) => done.has(id)),
      );
      // a cycle is left cleared, for the next read to report
      if (!ready.length) break;
      for (const formula of ready) {
        await Column.rederiveFormulaTree(
          context,
          formula,
          columns,
          source,
          ncMeta,
        );
        done.add(formula.id);
      }
      pending = pending.filter((c) => !done.has(c.id));
    }

    // other tables: formulas over a path to, or a lookup of, a changed column;
    // one scan for all of this table's changed columns
    const changed = [column, ...dependents.values()].filter(
      (c) => c.uidt !== UITypes.Button,
    );
    for (const {
      column: reader,
      context: readerContext,
    } of await getFormulasReferringColumnViaPath(context, changed, ncMeta)) {
      if (visited.has(reader.id)) continue;
      visited.add(reader.id);
      await (reader.uidt === UITypes.Button
        ? ButtonColumn
        : FormulaColumn
      ).update(readerContext, reader.id, { parsed_tree: null }, ncMeta);
      await View.clearSingleQueryCache(
        readerContext,
        reader.fk_model_id,
        null,
        ncMeta,
      );
      if (reader.uidt !== UITypes.Formula) continue;
      const readerColumns = await Column.list(
        readerContext,
        { fk_model_id: reader.fk_model_id },
        ncMeta,
      );
      await Column.rederiveFormulaTree(
        readerContext,
        readerColumns.find((c) => c.id === reader.id) ?? reader,
        readerColumns,
        await Column.formulaSource(readerContext, reader, ncMeta),
        ncMeta,
      );
      await Column.resetDependentFormulaTrees(
        readerContext,
        reader,
        ncMeta,
        visited,
      );
    }

    const lookups = await ncMeta
      .knex(MetaTable.COL_LOOKUP)
      .where('fk_workspace_id', context.workspace_id)
      .whereIn(
        'fk_lookup_column_id',
        changed.map((c) => c.id),
      )
      .select('fk_column_id', 'base_id');
    for (const { fk_column_id, base_id } of lookups) {
      if (visited.has(fk_column_id)) continue;
      visited.add(fk_column_id);
      const lookupContext = { ...context, base_id };
      const lookup = await Column.get(
        lookupContext,
        { colId: fk_column_id },
        ncMeta,
      );
      if (!lookup) continue;
      await View.clearSingleQueryCache(
        lookupContext,
        lookup.fk_model_id,
        null,
        ncMeta,
      );
      await Column.resetDependentFormulaTrees(
        lookupContext,
        lookup,
        ncMeta,
        visited,
      );
    }
  }

  private static async formulaSource(
    context: NcContext,
    column: Column,
    ncMeta = Noco.ncMeta,
  ) {
    const model = await Model.get(context, column.fk_model_id, false, ncMeta);
    return Source.get(context, model.source_id, false, ncMeta);
  }

  // re-validates one formula against `columns` and stores its tree
  private static async rederiveFormulaTree(
    context: NcContext,
    formula: Column,
    columns: Column[],
    source: Source,
    ncMeta = Noco.ncMeta,
  ) {
    try {
      const colOptions = await formula.getColOptions<FormulaColumn>(ncMeta);
      const parsedTree = await validateFormulaAndExtractTreeWithType({
        formula: colOptions.formula,
        columns,
        column: formula,
        clientOrSqlUi: SqlUiFactory.create({ client: source.type }),
        getMeta: async (metaContext, { id }) => {
          const related = await Model.get(metaContext, id, false, ncMeta);
          await related?.getColumns(ncMeta);
          return related;
        },
      });
      await FormulaColumn.update(
        context,
        formula.id,
        { parsed_tree: parsedTree },
        ncMeta,
      );
      await formula.getColOptions(ncMeta);
    } catch {
      // left cleared: a formula that no longer fits reports it on read
    }
  }

  @NcCache({
    key: (args, thisArg) => thisArg.id,
    onCacheHit: async (_args, result, thisArg) => {
      thisArg.colOptions = result;
    },
  })
  public async getColOptions<U = T>(
    ncMeta = Noco.ncMeta,
    cached?: CachedColOptions,
  ): Promise<U> {
    const context = this.context;
    let res: any;
    const value = cached && 'value' in cached ? cached.value : undefined;
    const list = cached && 'list' in cached ? cached.list : undefined;

    switch (this.uidt) {
      case UITypes.Lookup:
        res = await LookupColumn.read(context, this.id, ncMeta, value);
        break;
      case UITypes.Rollup:
        res = await RollupColumn.read(context, this.id, ncMeta, value);
        break;
      case UITypes.LinkToAnotherRecord:
        res = await LinkToAnotherRecordColumn.read(
          context,
          this.id,
          ncMeta,
          value,
        );
        break;
      case UITypes.Links:
        res = await LinksColumn.read(context, this.id, ncMeta, value);
        break;
      case UITypes.MultiSelect:
        res = await SelectOption.read(context, this.id, ncMeta, list);
        break;
      case UITypes.SingleSelect:
        res = await SelectOption.read(context, this.id, ncMeta, list);
        break;
      case UITypes.Formula:
        res = await FormulaColumn.read(context, this.id, ncMeta, value);
        break;
      case UITypes.Button:
        res = await ButtonColumn.read(context, this.id, ncMeta, value);

        // add default values if options are missing
        if (!res) {
          res = {
            type: 'url',
            theme: 'solid',
            color: 'brand',
            label: 'Button',
            error: 'Invalid configuration',
            formula_raw: '',
          };
        }

        break;
      case UITypes.QrCode:
        res = await QrCodeColumn.read(context, this.id, ncMeta, value);
        break;
      case UITypes.Barcode:
        res = await BarcodeColumn.read(context, this.id, ncMeta, value);
        break;
      case UITypes.LongText:
        if (this.meta?.[LongTextAiMetaProp] === true) {
          res = await AIColumn.read(context, this.id, ncMeta, value);
        }
        break;
      // default:
      //   res = await DbColumn.read(this.id);
      //   break;
    }
    this.colOptions = res;
    return res;
  }

  async loadModel(force = false, ncMeta = Noco.ncMeta): Promise<Model> {
    if (!this.model || force) {
      this.model = await Model.getByIdOrName(
        this.context,
        {
          // source_id: this.base_id,
          // db_alias: this.db_alias,
          id: this.fk_model_id,
        },
        ncMeta,
      );
    }

    return this.model;
  }

  /** `columns`, listed without a default view, as `list` returns them with `defaultViewId`. */
  public static async withDefaultViewMeta(
    context: NcContext,
    columns: Column[],
    defaultViewId: string | undefined,
    ncMeta = Noco.ncMeta,
  ): Promise<Column[]> {
    const viewColumns = defaultViewId
      ? await View.getColumns(context, defaultViewId, ncMeta)
      : [];
    if (!viewColumns.length) return columns;
    const viewColumnById = new Map(viewColumns.map((c) => [c.fk_column_id, c]));
    return columns.map((c) => {
      const column = new Column({
        ...c,
        meta: {
          ...parseMetaProp(c),
          defaultViewColOrder: viewColumnById.get(c.id)?.order,
          defaultViewColVisibility: viewColumnById.get(c.id)?.show,
        },
      });
      setModelContext(column, context);
      return column;
    });
  }

  @NcCache({
    key: (args) =>
      `${args[1].fk_model_id}:${args[1].fk_default_view_id ?? 'default'}:${
        args[1].includeDeleted ? 'd' : ''
      }`,
  })
  public static async list(
    context: NcContext,
    {
      fk_model_id,
      fk_default_view_id,
      includeDeleted,
    }: {
      fk_model_id: string;
      fk_default_view_id?: string;
      includeDeleted?: boolean;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<Column[]> {
    const cachedList = await NocoCache.getList(context, CacheScope.COLUMN, [
      fk_model_id,
    ]);
    let { list: columnsList } = cachedList;
    const { isNoneList } = cachedList;

    const defaultViewColumns = fk_default_view_id
      ? await View.getColumns(context, fk_default_view_id, ncMeta)
      : [];

    const defaultViewColumnMap = defaultViewColumns.reduce((acc, col) => {
      acc[col.fk_column_id] = col;
      return acc;
    }, {});

    if (!isNoneList && !columnsList.length) {
      columnsList = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.COLUMNS,
        {
          condition: {
            fk_model_id,
          },
          orderBy: {
            order: 'asc',
          },
        },
      );

      columnsList.forEach((column) => {
        column.meta = parseMetaProp(column);
        // Parse internal_meta field (internal, not exposed via API)
        column.internal_meta = parseMetaProp(column, 'internal_meta');
      });

      await NocoCache.setList(
        context,
        CacheScope.COLUMN,
        [fk_model_id],
        columnsList,
      );
    }

    if (!includeDeleted) {
      columnsList = columnsList.filter((c) => !c.deleted);
    }

    columnsList.sort(
      (a, b) =>
        (a.order != null ? a.order : Infinity) -
        (b.order != null ? b.order : Infinity),
    );

    const columns = columnsList.map((m) => {
      if (defaultViewColumns.length) {
        m.meta = {
          ...parseMetaProp(m),
          defaultViewColOrder: defaultViewColumnMap[m.id]?.order,
          defaultViewColVisibility: defaultViewColumnMap[m.id]?.show,
        };
      }
      const column = new Column(m);
      setModelContext(column, context);
      return column;
    });

    // Every column's options in three Redis calls, not one or two per column.
    const optionKey = (c: Column) => {
      const scope =
        c.uidt === UITypes.LongText
          ? c.meta?.[LongTextAiMetaProp] === true
            ? CacheScope.COL_LONG_TEXT
            : undefined
          : COL_OPTIONS_SCOPE[c.uidt];
      return scope && `${scope}:${c.id}`;
    };
    const keyed = columns.filter((c) => optionKey(c));
    const selects = columns.filter(
      (c) => c.uidt === UITypes.SingleSelect || c.uidt === UITypes.MultiSelect,
    );
    const [values, lists] = await Promise.all([
      NocoCache.getMany(context, keyed.map(optionKey)),
      NocoCache.getLists(
        context,
        CacheScope.COL_SELECT_OPTION,
        selects.map((c) => [c.id]),
      ),
    ]);
    const cached = new Map<string, CachedColOptions>([
      ...keyed.map((c, i): [string, CachedColOptions] => [
        c.id,
        { value: values[i] ?? null },
      ]),
      ...selects.map((c, i): [string, CachedColOptions] => [
        c.id,
        { list: lists[i] },
      ]),
    ]);

    await Promise.all(
      columns.map((column) =>
        column.getColOptions(ncMeta, cached.get(column.id)),
      ),
    );
    return columns;

    /*const columns = ncMeta
      .knex('nc_models_v2 as tab')
      .select(
        'col.id',
        'col.cn',
        'col._cn',
        'col.uidt',
        'rel.rel_cn',
        'rel.ref_rel_cn',
        'rel.id as rel_id'
      )
      .join('nc_columns_v2 as col', 'tab.id', 'col.model_id')
      .leftJoin(
        ncMeta
          .knex('nc_col_relations_v2 as r')
          .select(
            'r.*',
            'col1.cn as rel_cn',
            'col1._cn as _rel_cn',
            'col2.cn as ref_rel_cn',
            'col2._cn as _ref_rel_cn'
          )
          .join('nc_columns_v2 as col1', 'col1.id', 'r.rel_column_id')
          .join('nc_columns_v2 as col2', 'col2.id', 'r.ref_rel_column_id')
          .as('rel'),
        'col.id',
        'rel.column_id'
      )
      .condition(condition)
      .where({
        'tab.source_id': source_id,
        'tab.db_alias': db_alias
      });

    return columns.map(c => new Column(c));*/
  }

  @NcCache({
    key: (args) => `${args[1].colId}:${args[1].includeDeleted ? 'd' : ''}`,
  })
  public static async get<T = any>(
    context: NcContext,
    {
      colId,
      includeDeleted,
    }: {
      source_id?: string;
      db_alias?: string;
      colId: string;
      includeDeleted?: boolean;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<Column<T>> {
    let colData =
      colId &&
      (await NocoCache.get(
        context,
        `${CacheScope.COLUMN}:${colId}`,
        CacheGetType.TYPE_OBJECT,
      ));
    if (!colData) {
      colData = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.COLUMNS,
        colId,
      );
      if (colData) {
        try {
          colData.meta = JSON.parse(colData.meta);
        } catch {
          colData.meta = {};
        }
        colData.internal_meta = parseMetaProp(colData, 'internal_meta');
        await NocoCache.set(context, `${CacheScope.COLUMN}:${colId}`, colData);
      }
    }

    if (colData?.deleted && !includeDeleted) {
      return null;
    }

    if (colData) {
      const column = new Column(colData);
      setModelContext(column, {
        ...context,
        workspace_id: column.fk_workspace_id,
        base_id: column.base_id,
      });
      await column.getColOptions(ncMeta);
      return column;
    }
    return null;
  }

  id: string;

  static async delete(context: NcContext, id, ncMeta = Noco.ncMeta) {
    return Column.delete2(context, { id }, ncMeta);
  }
  static async delete2(
    context: NcContext,
    {
      id,
      includeDeleted,
      beforeRelatedColumnDelete,
      afterRelatedColumnDelete,
      beforeRelatedColumnUpdate,
      afterRelatedColumnUpdate,
    }: {
      id: string;
      includeDeleted?: boolean;
      beforeRelatedColumnDelete?: (
        context: { base_id: string; workspace_id: string },
        columnId: string,
      ) => Promise<void>;
      afterRelatedColumnDelete?: (
        context: { base_id: string; workspace_id: string },
        columnId: string,
      ) => Promise<void>;
      beforeRelatedColumnUpdate?: (
        context: { base_id: string; workspace_id: string },
        columnId: string,
      ) => Promise<void>;
      afterRelatedColumnUpdate?: (
        context: { base_id: string; workspace_id: string },
        columnId: string,
      ) => Promise<void>;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const col = await this.get(context, { colId: id, includeDeleted }, ncMeta);

    // if column is not found, return
    if (!col) {
      // A trashed column keeps its options for restore.
      if (
        includeDeleted ||
        !(await this.get(context, { colId: id, includeDeleted: true }, ncMeta))
      ) {
        await this.deleteOptionsOfMissingColumn(context, id, ncMeta);
      }
      return;
    }
    // If the column is one of CreatedBy, LastModifiedBy, CreatedAt, or LastModifiedAt
    // and it is a system column, then delete its alias columns as well.
    // This deletion is only performed through meta-sync because system columns
    // cannot be deleted via API calls.
    if (
      (
        [
          UITypes.CreatedTime,
          UITypes.LastModifiedTime,
          UITypes.LastModifiedBy,
          UITypes.CreatedBy,
        ] as UITypes[]
      ).includes(col.uidt) &&
      col.system
    ) {
      const aliasCols = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.COLUMNS,
        {
          condition: { uidt: col.uidt, system: false },
        },
      );
      for (const aliasCol of aliasCols) {
        await Column.delete(context, aliasCol.id, ncMeta);
      }
    }

    // Dependent QR Code, Barcode, Lookup, and Rollup columns are error-marked
    // (not cascade-deleted) by ColumnDeleteDependencyHandler in meta-dependency system.

    // Cross-base lookup/rollup error-marking is also handled by ColumnDeleteDependencyHandler.

    {
      const cachedList = await NocoCache.getList(context, CacheScope.COLUMN, [
        col.fk_model_id,
      ]);
      let { list: buttonColumns } = cachedList;
      const { isNoneList } = cachedList;
      if (!isNoneList && !buttonColumns.length) {
        buttonColumns = await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.COLUMNS,
          {
            condition: {
              fk_model_id: col.fk_model_id,
              uidt: UITypes.Button,
            },
          },
        );
      }
      buttonColumns = buttonColumns.filter((c) => c.uidt === UITypes.Button);

      for (const buttonCol of buttonColumns) {
        const buttonColumn = new Column(buttonCol);
        setModelContext(buttonColumn, context);
        const button = await buttonColumn.getColOptions<ButtonColumn>(ncMeta);

        if (button.type === 'url') {
          if (
            button.formula &&
            addFormulaErrorIfMissingColumn({
              formula: button,
              columnId: id,
              title: col?.title,
            })
          ) {
            await beforeRelatedColumnUpdate?.(context, buttonCol.id);
            await ButtonColumn.update(
              context,
              buttonCol.id,
              button as ButtonColumn & { parsed_tree?: any },
              ncMeta,
            );
            await afterRelatedColumnUpdate?.(context, buttonCol.id);
          }
        }
      }
    }

    {
      const cachedList = await NocoCache.getList(context, CacheScope.COLUMN, [
        col.fk_model_id,
      ]);
      let { list: aiColumns } = cachedList;
      const { isNoneList } = cachedList;
      if (!isNoneList && !aiColumns.length) {
        aiColumns = await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.COLUMNS,
          {
            condition: {
              fk_model_id: col.fk_model_id,
              uidt: UITypes.LongText,
            },
          },
        );
      }

      parseMetaProp(col);

      aiColumns = aiColumns.filter((c) => isAIPromptCol(c));

      for (const aiCol of aiColumns) {
        const aiColumn = new Column(aiCol);
        setModelContext(aiColumn, context);
        const ai = await aiColumn.getColOptions<AIColumn>(ncMeta);

        if (!ai) continue;

        /*
          if prompt includes deleted column id {column_id}, add error and update
        */
        if (ai.prompt && ai.prompt.match(/{column_id}/)) {
          ai.error = `Field '${col.title}' not found`;
          await beforeRelatedColumnUpdate?.(context, aiCol.id);
          await AIColumn.update(context, aiCol.id, ai, ncMeta);
          await afterRelatedColumnUpdate?.(context, aiCol.id);
        }
      }
    }

    {
      const cachedList = await NocoCache.getList(context, CacheScope.COLUMN, [
        col.fk_model_id,
      ]);
      let { list: formulaColumns } = cachedList;
      const { isNoneList } = cachedList;
      if (!isNoneList && !formulaColumns.length) {
        formulaColumns = await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.COLUMNS,
          {
            condition: {
              fk_model_id: col.fk_model_id,
              uidt: UITypes.Formula,
            },
          },
        );
      }
      formulaColumns = formulaColumns.filter((c) => c.uidt === UITypes.Formula);

      for (const formulaCol of formulaColumns) {
        const formulaColumn = new Column(formulaCol);
        setModelContext(formulaColumn, context);
        const formula = await formulaColumn.getColOptions<FormulaColumn>(
          ncMeta,
        );

        // Orphaned formula column: COLUMNS row carries uidt=Formula but its
        // COL_FORMULA option row is already gone (FormulaColumn.read → null).
        // Skip like the AI branch above instead of dereferencing null.
        if (!formula) continue;

        if (
          formula.formula &&
          addFormulaErrorIfMissingColumn({
            formula,
            columnId: id,
            title: col?.title,
          })
        ) {
          await beforeRelatedColumnUpdate?.(context, formulaCol.id);
          await FormulaColumn.update(
            context,
            formulaCol.id,
            formula as FormulaColumn & { parsed_tree?: any },
            ncMeta,
          );
          await afterRelatedColumnUpdate?.(context, formulaCol.id);
        }
      }

      // formulas in other tables reaching this column through `{Link}.{Field}`
      for (const {
        column: formulaColumn,
        context: formulaContext,
      } of await getFormulasReferringColumnViaPath(context, col, ncMeta)) {
        const formula = await formulaColumn.getColOptions<
          FormulaColumn | ButtonColumn
        >(ncMeta);
        if (
          !formula ||
          !addFormulaErrorIfMissingColumn({
            formula,
            columnId: id,
            title: col?.title,
          })
        ) {
          continue;
        }
        await beforeRelatedColumnUpdate?.(formulaContext, formulaColumn.id);
        if (formulaColumn.uidt === UITypes.Button) {
          await ButtonColumn.update(
            formulaContext,
            formulaColumn.id,
            {
              type: (formula as ButtonColumn).type,
              error: formula.error,
            },
            ncMeta,
          );
        } else {
          await FormulaColumn.update(
            formulaContext,
            formulaColumn.id,
            formula as FormulaColumn & { parsed_tree?: any },
            ncMeta,
          );
        }
        await afterRelatedColumnUpdate?.(formulaContext, formulaColumn.id);
        await View.clearSingleQueryCache(
          formulaContext,
          formulaColumn.fk_model_id,
          null,
          ncMeta,
        );
      }
    }

    // Clear fk_display_value_column_id on LTAR columns referencing the deleted column.
    // Reused from the EE trash flow, where soft-delete must clear the FK before
    // the runtime ever queries against a soft-deleted display column.
    await Column.clearDisplayValueColumnReferences(context, id, ncMeta);

    // Delete from view columns
    let colOptionTableName = null;
    let cacheScopeName = null;
    switch (col.uidt) {
      case UITypes.Rollup:
        colOptionTableName = MetaTable.COL_ROLLUP;
        cacheScopeName = CacheScope.COL_ROLLUP;
        break;
      case UITypes.Lookup:
        colOptionTableName = MetaTable.COL_LOOKUP;
        cacheScopeName = CacheScope.COL_LOOKUP;
        break;
      case UITypes.LinkToAnotherRecord:
      case UITypes.Links:
        colOptionTableName = MetaTable.COL_RELATIONS;
        cacheScopeName = CacheScope.COL_RELATION;
        break;
      case UITypes.MultiSelect:
      case UITypes.SingleSelect:
        colOptionTableName = MetaTable.COL_SELECT_OPTIONS;
        cacheScopeName = CacheScope.COL_SELECT_OPTION;
        break;
      case UITypes.Formula:
        colOptionTableName = MetaTable.COL_FORMULA;
        cacheScopeName = CacheScope.COL_FORMULA;
        break;
      case UITypes.Button:
        colOptionTableName = MetaTable.COL_BUTTON;
        cacheScopeName = CacheScope.COL_BUTTON;
        break;
      case UITypes.QrCode:
        colOptionTableName = MetaTable.COL_QRCODE;
        cacheScopeName = CacheScope.COL_QRCODE;
        break;
      case UITypes.Barcode:
        colOptionTableName = MetaTable.COL_BARCODE;
        cacheScopeName = CacheScope.COL_BARCODE;
        break;
      case UITypes.LongText:
        if (col.meta?.[LongTextAiMetaProp] === true) {
          colOptionTableName = MetaTable.COL_LONG_TEXT;
          cacheScopeName = CacheScope.COL_LONG_TEXT;
        }
        break;
    }

    if (colOptionTableName && cacheScopeName) {
      await beforeRelatedColumnDelete?.(context, col.id);
    }

    // Delete from all view columns.
    // MAP_VIEW_COLUMNS is included: map views insert a column row for every
    // column (insertColumnToAllViews' MAP branch has no system/FK skip), so a
    // deleted column would otherwise orphan its map view-column row —
    // "Column not found for viewOrTableColumn" on the read path.
    const viewColumnTables = [
      MetaTable.GRID_VIEW_COLUMNS,
      MetaTable.FORM_VIEW_COLUMNS,
      MetaTable.KANBAN_VIEW_COLUMNS,
      MetaTable.GALLERY_VIEW_COLUMNS,
      MetaTable.CALENDAR_VIEW_COLUMNS,
      MetaTable.MAP_VIEW_COLUMNS,
      // LIST_VIEW_COLUMNS (EE nested-records list view): a list view level holds
      // a per-column row too, so drop it here like every other view type —
      // otherwise the deleted column orphans its list-view-column row. No-op in
      // CE, which has no list-view-column rows.
      MetaTable.LIST_VIEW_COLUMNS,
    ];
    const viewColumnCacheScope = [
      CacheScope.GRID_VIEW_COLUMN,
      CacheScope.FORM_VIEW_COLUMN,
      CacheScope.KANBAN_VIEW_COLUMN,
      CacheScope.GALLERY_VIEW_COLUMN,
      CacheScope.CALENDAR_VIEW_COLUMN,
      CacheScope.MAP_VIEW_COLUMN,
      CacheScope.LIST_VIEW_COLUMN,
    ];

    for (let i = 0; i < viewColumnTables.length; i++) {
      const table = viewColumnTables[i];
      const cacheScope = viewColumnCacheScope[i];
      const viewColumns = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        table,
        {
          condition: { fk_column_id: id },
        },
      );
      await ncMeta.metaDelete(context.workspace_id, context.base_id, table, {
        fk_column_id: id,
      });
      for (const viewColumn of viewColumns) {
        await NocoCache.deepDel(
          context,
          `${cacheScope}:${viewColumn.id}`,
          CacheDelDirection.CHILD_TO_PARENT,
        );
      }
    }

    // Nested-records list views (EE) nest a leaf level by a self-link column
    // (fk_self_link_column_id). Deleting that column must RESET the tree —
    // mirroring how deleting a grid group-by column drops the grouping — so the
    // level falls back to a flat list instead of pointing at a dead column
    // (which otherwise leaves a dangling ref and stale nested output). No-op in
    // CE. Only the self-link (tree) ref is reset here; between-level links are
    // handled by the list view's own level lifecycle.
    const nestedLevels = await ncMeta.metaList2(
      context.workspace_id,
      context.base_id,
      MetaTable.LIST_VIEW_LEVELS,
      { condition: { fk_self_link_column_id: id } },
    );
    for (const level of nestedLevels) {
      await ncMeta.metaUpdate(
        context.workspace_id,
        context.base_id,
        MetaTable.LIST_VIEW_LEVELS,
        { fk_self_link_column_id: null, enable_nested_records: false },
        level.id,
      );
      // Patched, not evicted: `deepDel` would unlink the level from its view's
      // list, which `ListViewLevel.list` only rebuilds once that list is empty.
      await NocoCache.update(
        context,
        `${CacheScope.LIST_VIEW_LEVEL}:${level.id}`,
        { fk_self_link_column_id: null, enable_nested_records: false },
      );
    }

    // Get LTAR columns in which current column is referenced as foreign key
    const ltarColumns = await ncMeta.metaList2(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_RELATIONS,
      {
        xcCondition: {
          _or: [
            { fk_child_column_id: { eq: col.id } },
            { fk_parent_column_id: { eq: col.id } },
            { fk_mm_child_column_id: { eq: col.id } },
            { fk_mm_parent_column_id: { eq: col.id } },
          ],
        },
      },
    );

    // Delete LTAR columns in which current column is referenced as foreign key
    for (const ltarColumn of ltarColumns) {
      await beforeRelatedColumnDelete?.(context, ltarColumn.fk_column_id);
      await Column.delete(context, ltarColumn.fk_column_id, ncMeta);
      await afterRelatedColumnDelete?.(context, ltarColumn.fk_column_id);
    }

    // Delete FileReference
    await FileReference.bulkDelete(context, { fk_column_id: col.id }, ncMeta);

    // Columns
    await ncMeta.metaDelete(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      col.id,
    );
    await NocoCache.deepDel(
      context,
      `${CacheScope.COLUMN}:${col.id}`,
      CacheDelDirection.CHILD_TO_PARENT,
    );

    // Column row first: these writes are not atomic, and an interruption must
    // not leave a live column whose colOptions is null.
    if (colOptionTableName && cacheScopeName) {
      await ncMeta.metaDelete(
        context.workspace_id,
        context.base_id,
        colOptionTableName,
        {
          fk_column_id: col.id,
        },
      );
      await afterRelatedColumnDelete?.(context, col.id);
      await NocoCache.deepDel(
        context,
        `${cacheScopeName}:${col.id}`,
        CacheDelDirection.CHILD_TO_PARENT,
      );
    }

    // on column delete, delete any optimised single query cache
    {
      await View.clearSingleQueryCache(context, col.fk_model_id, null, ncMeta);
    }

    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
  }

  // Option rows an interrupted delete left behind after removing the column row.
  private static async deleteOptionsOfMissingColumn(
    context: NcContext,
    columnId: string,
    ncMeta = Noco.ncMeta,
  ) {
    for (const [colOptionTableName, cacheScopeName] of [
      [MetaTable.COL_ROLLUP, CacheScope.COL_ROLLUP],
      [MetaTable.COL_LOOKUP, CacheScope.COL_LOOKUP],
      [MetaTable.COL_RELATIONS, CacheScope.COL_RELATION],
      [MetaTable.COL_SELECT_OPTIONS, CacheScope.COL_SELECT_OPTION],
      [MetaTable.COL_FORMULA, CacheScope.COL_FORMULA],
      [MetaTable.COL_BUTTON, CacheScope.COL_BUTTON],
      [MetaTable.COL_QRCODE, CacheScope.COL_QRCODE],
      [MetaTable.COL_BARCODE, CacheScope.COL_BARCODE],
      [MetaTable.COL_LONG_TEXT, CacheScope.COL_LONG_TEXT],
    ]) {
      await ncMeta.metaDelete(
        context.workspace_id,
        context.base_id,
        colOptionTableName,
        { fk_column_id: columnId },
      );
      await NocoCache.deepDel(
        context,
        `${cacheScopeName}:${columnId}`,
        CacheDelDirection.CHILD_TO_PARENT,
      );
    }
  }

  static async update(
    context: NcContext,
    colId: string,
    column: Partial<Column> & Partial<Pick<ColumnReqType, 'column_order'>>,
    ncMeta = Noco.ncMeta,
    skipFormulaInvalidate = false,
  ) {
    return this.update2(
      context,
      { colId, column, skipFormulaInvalidate },
      ncMeta,
    );
  }

  static async update2(
    context: NcContext,
    param: {
      colId: string;
      column: Partial<Column> & Partial<Pick<ColumnReqType, 'column_order'>>;
      skipFormulaInvalidate?: boolean;
      isSimpleUpdate?: boolean;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const { colId, column, skipFormulaInvalidate = false } = param;

    // Simple update path: only title/description — persist and clear cache
    if (param.isSimpleUpdate) {
      const oldCol = await Column.get(context, { colId }, ncMeta);
      if (!oldCol) NcError.get(context).fieldNotFound(colId);

      const updateObj = extractProps(column, [
        'title',
        'description',
        'readonly',
      ]);

      await ncMeta.metaUpdate(
        context.workspace_id,
        context.base_id,
        MetaTable.COLUMNS,
        updateObj,
        colId,
      );

      await NocoCache.update(
        context,
        `${CacheScope.COLUMN}:${colId}`,
        updateObj,
      );

      // clear single query cache for the column's model
      await View.clearSingleQueryCache(
        context,
        oldCol.fk_model_id,
        null,
        ncMeta,
      );

      await invalidateBaseSchema(context, ncMeta).catch(() => {
        logger.error('Failed to invalidate the base schema cache');
      });

      return this.get(context, { colId }, ncMeta);
    }

    const oldCol = await Column.get(context, { colId }, ncMeta);

    // Column.get returns null for a missing or soft-deleted column.
    if (!oldCol) NcError.get(context).fieldNotFound(colId);

    // insertColOption() dispatches on the incoming uidt, so without one the
    // delete below would drop colOptions it can never rebuild. Same `||`
    // fallback as that dispatch.
    const incomingUidt =
      column.uidt || (column as { ui_data_type?: UITypes }).ui_data_type;

    const requiredColAvail =
      !!incomingUidt &&
      (!requiredColumnsToRecreate[oldCol.uidt] ||
        requiredColumnsToRecreate[oldCol.uidt].every((k) => column[k]));

    if (requiredColAvail) {
      switch (oldCol.uidt) {
        case UITypes.Lookup: {
          // LookupColumn.insert()

          await ncMeta.metaDelete(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_LOOKUP,
            {
              fk_column_id: colId,
            },
          );
          await NocoCache.deepDel(
            context,
            `${CacheScope.COL_LOOKUP}:${colId}`,
            CacheDelDirection.CHILD_TO_PARENT,
          );
          break;
        }
        case UITypes.Rollup: {
          await ncMeta.metaDelete(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_ROLLUP,
            {
              fk_column_id: colId,
            },
          );
          await NocoCache.deepDel(
            context,
            `${CacheScope.COL_ROLLUP}:${colId}`,
            CacheDelDirection.CHILD_TO_PARENT,
          );
          break;
        }

        case UITypes.Links:
        case UITypes.LinkToAnotherRecord: {
          await ncMeta.metaDelete(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_RELATIONS,
            {
              fk_column_id: colId,
            },
          );
          await NocoCache.deepDel(
            context,
            `${CacheScope.COL_RELATION}:${colId}`,
            CacheDelDirection.CHILD_TO_PARENT,
          );
          break;
        }
        case UITypes.Formula: {
          await ncMeta.metaDelete(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_FORMULA,
            {
              fk_column_id: colId,
            },
          );

          await NocoCache.deepDel(
            context,
            `${CacheScope.COL_FORMULA}:${colId}`,
            CacheDelDirection.CHILD_TO_PARENT,
          );
          break;
        }

        case UITypes.Button: {
          // Visibility-condition filters are keyed on the (stable) column id, so
          // they survive this colOption rebuild. Only wipe them when the column
          // is being converted away from Button — otherwise the delta-based
          // filter CRUD in the column-update service (applyFilterCrud) would drop
          // every filter that wasn't re-sent with a create/update/delete status.
          if (incomingUidt !== UITypes.Button) {
            await Filter.deleteAllByButtonColumn(context, colId, ncMeta);
          }

          await ncMeta.metaDelete(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_BUTTON,
            {
              fk_column_id: colId,
            },
          );

          await NocoCache.deepDel(
            context,
            `${CacheScope.COL_BUTTON}:${colId}`,
            CacheDelDirection.CHILD_TO_PARENT,
          );
          break;
        }

        case UITypes.QrCode: {
          await ncMeta.metaDelete(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_QRCODE,
            {
              fk_column_id: colId,
            },
          );

          await NocoCache.deepDel(
            context,
            `${CacheScope.COL_QRCODE}:${colId}`,
            CacheDelDirection.CHILD_TO_PARENT,
          );
          break;
        }

        case UITypes.Barcode: {
          await ncMeta.metaDelete(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_BARCODE,
            {
              fk_column_id: colId,
            },
          );

          await NocoCache.deepDel(
            context,
            `${CacheScope.COL_BARCODE}:${colId}`,
            CacheDelDirection.CHILD_TO_PARENT,
          );
          break;
        }

        case UITypes.MultiSelect:
        case UITypes.SingleSelect: {
          await ncMeta.metaDelete(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_SELECT_OPTIONS,
            {
              fk_column_id: colId,
            },
          );

          await NocoCache.deepDel(
            context,
            `${CacheScope.COL_SELECT_OPTION}:${colId}:list`,
            CacheDelDirection.PARENT_TO_CHILD,
          );
          break;
        }

        case UITypes.LongText: {
          await ncMeta.metaDelete(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_LONG_TEXT,
            {
              fk_column_id: colId,
            },
          );

          await NocoCache.deepDel(
            context,
            `${CacheScope.COL_LONG_TEXT}:${colId}`,
            CacheDelDirection.CHILD_TO_PARENT,
          );
          break;
        }
      }
    }
    const updateObj = extractProps(column, [
      'column_name',
      'title',
      'description',
      'uidt',
      'dt',
      'np',
      'ns',
      'clen',
      'cop',
      'pk',
      'rqd',
      'un',
      'ct',
      'ai',
      'unique',
      'cdf',
      'cc',
      'csn',
      'dtx',
      'dtxp',
      'dtxs',
      'au',
      'pv',
      'system',
      'validate',
      'meta',
      'internal_meta', // Internal field for constraint metadata (not exposed via API)
      'readonly',
    ]);

    if (column.validate) {
      if (typeof column.validate === 'string')
        updateObj.validate = column.validate;
      else updateObj.validate = JSON.stringify(column.validate);
    }

    // get qr code columns and delete if target type is not supported by QR code column type
    // An absent uidt means "type unchanged", not "unsupported" — without the
    // guard a description-only update drops every dependent QR/Barcode column.
    if (
      updateObj.uidt &&
      !AllowedColumnTypesForQrAndBarcodes.includes(updateObj.uidt)
    ) {
      const qrCodeCols = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.COL_QRCODE,
        {
          condition: { fk_qr_value_column_id: colId },
        },
      );
      const barcodeCols = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.COL_BARCODE,
        {
          condition: { fk_barcode_value_column_id: colId },
        },
      );
      for (const qrCodeCol of qrCodeCols) {
        await Column.delete(context, qrCodeCol.fk_column_id, ncMeta);
      }
      for (const barcodeCol of barcodeCols) {
        await Column.delete(context, barcodeCol.fk_column_id, ncMeta);
      }
    }
    if (
      column.column_order &&
      column.column_order.order &&
      column.column_order.view_id
    ) {
      const viewColumn = (
        await View.getColumns(context, column.column_order.view_id, ncMeta)
      ).find((col) => col.fk_column_id === column.id);
      // viewColumn can be undefined when column_order.view_id references a
      // deleted view, or when this column has no row in that view's columns
      // table. Skip the order update silently — there's nothing to update.
      if (viewColumn) {
        await View.updateColumn(
          context,
          column.column_order.view_id,
          viewColumn.id,
          {
            order: column.column_order.order,
          },
          ncMeta,
        );
      }
    }

    if (updateObj.internal_meta !== undefined) {
      updateObj.internal_meta = withAttachmentCleanupMark(
        updateObj.internal_meta,
        oldCol.internal_meta?.attachment_cleanup_pending,
      );
    }

    // Validate internal_meta if present
    if (
      updateObj.internal_meta &&
      typeof updateObj.internal_meta === 'object'
    ) {
      const { validateColumnInternalMeta } = await import(
        '~/types/column-internal-meta'
      );
      validateColumnInternalMeta(updateObj.internal_meta);
    }

    // set meta and internal_meta (internal_meta is internal, not exposed via API)
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      prepareForDb(updateObj, ['meta', 'internal_meta']),
      colId,
    );

    await NocoCache.update(
      context,
      `${CacheScope.COLUMN}:${colId}`,
      prepareForResponse(updateObj, ['meta', 'internal_meta']),
    );

    // insert new col options only if existing colOption meta is deleted
    if (requiredColAvail) {
      await this.insertColOption(context, column, colId, ncMeta);
    }

    // on column update, delete any optimised single query cache
    await View.clearSingleQueryCache(context, oldCol.fk_model_id, null, ncMeta);

    const updatedColumn = await Column.get(context, { colId }, ncMeta);
    if (!skipFormulaInvalidate) {
      // reset the trees of formulas/buttons over this column, in this table
      // and in others, and of those over them: a tree carries types read from
      // the trees it references
      // (awaited: the dependency handlers that run next re-derive these trees)
      await Column.resetDependentFormulaTrees(
        context,
        updatedColumn,
        ncMeta,
      ).catch((err) => {
        // a formula that no longer fits reports that on its next read
        logger.error(err);
      });
    }

    // Other models' compiled single-query SQL can embed this column (via FK,
    // Lookup, or Rollup). A physical column RENAME changes the column name baked
    // into that SQL — including for transitive multi-hop Lookup/Rollup chains —
    // so walk the full dependency graph. Non-rename updates can't have stale
    // transitive referrers, so the cheap one-hop scan is enough.
    if (oldCol.column_name !== updatedColumn.column_name) {
      await clearSingleQueryCacheForRenamedColumnReferences(
        context,
        oldCol,
        ncMeta,
      );
    } else {
      await clearSingleQueryCacheForColumnReferences(context, oldCol, ncMeta);
    }

    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });

    return this.get(context, { colId }, ncMeta);
  }

  static async updateCustomIndexName(
    context: NcContext,
    colId: string,
    customIndexName: string,
    ncMeta = Noco.ncMeta,
  ) {
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      {
        custom_index_name: customIndexName ?? null,
      },
      colId,
    );

    await NocoCache.update(context, `${CacheScope.COLUMN}:${colId}`, {
      custom_index_name: customIndexName,
    });
  }

  static async updateFormulaColumnToNewType(
    context: NcContext,
    {
      formulaColumn,
      destinationColumn,
      ncMeta = Noco.ncMeta,
    }: {
      formulaColumn: Column;
      destinationColumn: Column;
      ncMeta?: MetaService;
    },
  ) {
    const updateObj = extractProps(destinationColumn, [
      'column_name',
      'title',
      'description',
      'uidt',
      'dt',
      'np',
      'ns',
      'clen',
      'cop',
      'pk',
      'rqd',
      'un',
      'ct',
      'ai',
      'unique',
      'cdf',
      'cc',
      'csn',
      'dtx',
      'dtxp',
      'dtxs',
      'au',
      'pv',
      'system',
      'validate',
      'meta',
    ]);
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      prepareForDb(updateObj),
      formulaColumn.id,
    );
    await ncMeta.metaDelete(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_FORMULA,
      {
        fk_column_id: formulaColumn.id,
      },
    );
    await ncMeta.metaDelete(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      destinationColumn.id,
    );
    // update the caches to reflect new columns
    await NocoCache.update(
      context,
      `${CacheScope.COLUMN}:${formulaColumn.id}`,
      prepareForResponse(updateObj),
    );
    await NocoCache.del(
      context,
      `${CacheScope.COLUMN}:${destinationColumn.id}`,
    );
    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
  }

  static async updateAlias(
    context: NcContext,
    colId: string,
    { title }: { title: string },
    ncMeta = Noco.ncMeta,
  ) {
    // set meta
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      {
        title,
      },
      colId,
    );

    await NocoCache.update(context, `${CacheScope.COLUMN}:${colId}`, { title });

    const column = await Column.get(context, { colId }, ncMeta);

    await View.clearSingleQueryCache(context, column.fk_model_id, null, ncMeta);
    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
  }

  public getValidators(): any {
    if (this.validate && typeof this.validate === 'string')
      try {
        return JSON.parse(this.validate);
      } catch {}
    return null;
  }

  async delete(ncMeta = Noco.ncMeta) {
    return await Column.delete(this.context, this.id, ncMeta);
  }

  static async checkTitleAvailable(
    context: NcContext,
    {
      column_name,
      fk_model_id,
      exclude_id,
    }: { column_name; fk_model_id; exclude_id? },
    ncMeta = Noco.ncMeta,
  ) {
    // Physical column_name must be unique including soft-deleted columns
    // (the physical DB column still exists even when trashed)
    return !(await ncMeta.metaGet2(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      {
        column_name,
        fk_model_id,
      },
      null,
      exclude_id && { id: { neq: exclude_id } },
    ));
  }

  static async checkAliasAvailable(
    context: NcContext,
    { title, fk_model_id, exclude_id }: { title; fk_model_id; exclude_id? },
    ncMeta = Noco.ncMeta,
  ) {
    return !(await ncMeta.metaGet2(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      {
        title,
        fk_model_id,
      },
      null,
      {
        _and: [
          ...(exclude_id ? [{ id: { neq: exclude_id } }] : []),
          // Exclude soft-deleted columns from uniqueness check
          { _or: [{ deleted: { eq: false } }, { deleted: { eq: null } }] },
        ],
      },
    ));
  }

  static async markAsSystemField(
    context: NcContext,
    colId: string,
    system = true,
    ncMeta = Noco.ncMeta,
  ) {
    // update system field in meta db
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      {
        system,
      },
      colId,
    );

    await NocoCache.update(context, `${CacheScope.COLUMN}:${colId}`, {
      system,
    });
    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
  }

  static getMaxColumnNameLength(sqlClientType: string) {
    // no limit for sqlite but set as 255
    let fieldLengthLimit = 255;
    if (sqlClientType === 'mysql2' || sqlClientType === 'mysql') {
      fieldLengthLimit = 64;
    } else if (sqlClientType === 'pg') {
      fieldLengthLimit = 59;
    } else if (sqlClientType === 'mssql') {
      // T-SQL identifiers map to sysname (nvarchar(128)); 128 is the hard
      // cap. Without this branch the validator passes 129–255 char names
      // that knex then fails to CREATE/ALTER.
      fieldLengthLimit = 128;
    } else if (sqlClientType === 'oracledb') {
      // Oracle 12.2+ identifiers cap at 128 bytes.
      fieldLengthLimit = 128;
    }
    return fieldLengthLimit;
  }

  static async updateMeta(
    context: NcContext,
    { colId, meta }: { colId: string; meta: any },
    ncMeta = Noco.ncMeta,
  ) {
    // set meta
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      prepareForDb({ meta }),
      colId,
    );

    await NocoCache.update(
      context,
      `${CacheScope.COLUMN}:${colId}`,
      prepareForResponse({ meta }),
    );

    // Meta is baked into the compiled single-query plans (this model and any
    // Lookup/Rollup referrer).
    const col = await Column.get(context, { colId }, ncMeta);
    await View.clearSingleQueryCache(context, col.fk_model_id, null, ncMeta);
    await clearSingleQueryCacheForColumnReferences(context, col, ncMeta);

    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
  }

  static async setAttachmentCleanupPending(
    context: NcContext,
    { colId, pending }: { colId: string; pending: boolean },
    ncMeta = Noco.ncMeta,
  ) {
    const column = await Column.get(context, { colId }, ncMeta);
    if (!column) NcError.get(context).fieldNotFound(colId);

    const internal_meta = withAttachmentCleanupMark(
      column.internal_meta,
      pending,
    );
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      prepareForDb({ internal_meta }, 'internal_meta'),
      colId,
    );
    await NocoCache.update(
      context,
      `${CacheScope.COLUMN}:${colId}`,
      prepareForResponse({ internal_meta }, 'internal_meta'),
    );
  }

  static async updateValidation(
    context: NcContext,
    { colId, validate }: { colId: string; validate: any },
    ncMeta = Noco.ncMeta,
  ) {
    // set meta
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      prepareForDb({ validate }, 'validate'),
      colId,
    );

    await NocoCache.update(context, `${CacheScope.COLUMN}:${colId}`, {
      validate,
    });
  }

  static async updateTargetView(
    context: NcContext,
    { colId, fk_target_view_id }: { colId: string; fk_target_view_id: string },
    ncMeta = Noco.ncMeta,
  ) {
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_RELATIONS,
      {
        fk_target_view_id,
      },
      {
        fk_column_id: colId,
      },
    );

    await NocoCache.update(context, `${CacheScope.COL_RELATION}:${colId}`, {
      fk_target_view_id,
    });
    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
  }

  static async updateDisplayValueColumn(
    context: NcContext,
    {
      colId,
      fk_display_value_column_id,
    }: { colId: string; fk_display_value_column_id: string | null },
    ncMeta = Noco.ncMeta,
  ) {
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_RELATIONS,
      {
        fk_display_value_column_id,
      },
      {
        fk_column_id: colId,
      },
    );

    await NocoCache.update(context, `${CacheScope.COL_RELATION}:${colId}`, {
      fk_display_value_column_id,
    });
    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
  }

  // Clear fk_display_value_column_id on every LTAR row that points at `colId`.
  // Direct knex (not metaList2) catches cross-base LTAR references; scoped by
  // fk_workspace_id for tenant safety. The lookup is backed by the
  // nc_col_relations_v2_fk_display_value_column_id_index added in
  // nc_202605050000_ltar_display_value_column.
  static async clearDisplayValueColumnReferences(
    context: NcContext,
    colId: string,
    ncMeta = Noco.ncMeta,
  ) {
    const links = await ncMeta
      .knex(MetaTable.COL_RELATIONS)
      .select('fk_column_id', 'base_id', 'fk_workspace_id')
      .where({
        fk_display_value_column_id: colId,
        fk_workspace_id: context.workspace_id,
      });

    for (const link of links) {
      const linkContext = {
        ...context,
        workspace_id: link.fk_workspace_id,
        base_id: link.base_id,
      };
      await Column.updateDisplayValueColumn(
        linkContext,
        {
          colId: link.fk_column_id,
          fk_display_value_column_id: null,
        },
        ncMeta,
      );
      // A display value link's compiled reads embedded the override; so do its referrers'
      const owner = await ncMeta.metaGet2(
        linkContext.workspace_id,
        linkContext.base_id,
        MetaTable.COLUMNS,
        link.fk_column_id,
      );
      if (owner?.pv) {
        await View.clearSingleQueryCache(
          linkContext,
          owner.fk_model_id,
          null,
          ncMeta,
        );
        await clearSingleQueryCacheForReferencingModels(
          linkContext,
          owner.fk_model_id,
          ncMeta,
        );
      }
    }
  }

  static async bulkInsert(
    context: NcContext,
    param: {
      columns: Column[];
      fk_model_id: any;
      source_id: string;
      base_id: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const extractedColumnMetas = [];
    const columns = [];

    // add fk_model_id
    const inReplay = isReplay();
    const sandboxColumnIds = inReplay
      ? getReplay('sandboxColumnIds')
      : undefined;
    const presetIds = param.columns.map(
      (column) =>
        (inReplay && column.id) ||
        sandboxColumnIds?.[column.column_name] ||
        sandboxColumnIds?.[column.title],
    );
    const newIds = await ncMeta.genNanoids(
      MetaTable.COLUMNS,
      presetIds.filter((id) => !id).length,
    );
    let nextId = 0;
    for (const [i, column] of param.columns.entries()) {
      // pre-populate column meta to use while inserting colOptions
      const id = presetIds[i] || newIds[nextId++];
      const colWithId = {
        ...column,
        id,
        base_id: param.base_id,
        source_id: param.source_id,
        fk_model_id: param.fk_model_id,
      };

      const insertObj = extractProps(colWithId as any, [
        'id',
        'fk_model_id',
        'column_name',
        'description',
        'title',
        'uidt',
        'dt',
        'np',
        'ns',
        'clen',
        'cop',
        'pk',
        'rqd',
        'un',
        'ct',
        'ai',
        'unique',
        'cdf',
        'cc',
        'csn',
        'dtx',
        'dtxp',
        'dtxs',
        'au',
        'pv',
        'order',
        'base_id',
        'source_id',
        'system',
        'meta',
        'internal_meta',
        'readonly',
      ]);

      if (column.meta && typeof column.meta === 'object') {
        insertObj.meta = JSON.stringify(column.meta);
      }

      if (insertObj.internal_meta) {
        insertObj.internal_meta = withAttachmentCleanupMark(
          insertObj.internal_meta,
          false,
        );
      }

      if (
        insertObj.internal_meta &&
        typeof insertObj.internal_meta === 'object'
      ) {
        validateColumnInternalMeta(insertObj.internal_meta);
        insertObj.internal_meta = JSON.stringify(insertObj.internal_meta);
      }

      if (column.validate) {
        if (typeof column.validate === 'string')
          insertObj.validate = column.validate;
        else insertObj.validate = JSON.stringify(column.validate);
      }
      extractedColumnMetas.push(insertObj);

      columns.push(colWithId);
    }

    if (columns.length === 0) return [];

    // bulk insert columns
    await ncMeta.bulkMetaInsert(
      context.workspace_id,
      context.base_id,
      MetaTable.COLUMNS,
      extractedColumnMetas,
      true,
    );

    await Column.bulkInsertColOption(context, columns, ncMeta);

    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
    return columns;
  }

  private static async bulkInsertColOption<T>(
    context: NcContext,
    columns: (Partial<T> & { source_id?: string; [p: string]: any })[],
    ncMeta = Noco.ncMeta,
  ) {
    const insertGroups = new Map<UITypes, Record<string, any>[]>();

    for (const column of columns) {
      const groupKey =
        column.uidt === UITypes.MultiSelect
          ? UITypes.SingleSelect
          : column.uidt;
      let insertArr = insertGroups.get(groupKey);
      if (!insertArr) {
        insertGroups.set(groupKey, (insertArr = []));
      }
      switch (column.uidt || column.ui_data_type) {
        case UITypes.Lookup:
          // LookupColumn.insert()
          insertArr.push({
            fk_column_id: column.id,
            fk_relation_column_id: column.fk_relation_column_id,
            fk_lookup_column_id: column.fk_lookup_column_id,
          });
          break;

        case UITypes.Rollup: {
          insertArr.push({
            fk_column_id: column.id,
            fk_relation_column_id: column.fk_relation_column_id,

            fk_rollup_column_id: column.fk_rollup_column_id,
            rollup_function: column.rollup_function,
            rollup_formula: column.rollup_formula,
            parsed_tree: stringifyMetaProp(column, 'parsed_tree', null),
          });
          break;
        }
        case UITypes.Links:
        case UITypes.LinkToAnotherRecord: {
          insertArr.push({
            fk_column_id: column.id,
            type: column.type,

            fk_child_column_id: column.fk_child_column_id,
            fk_parent_column_id: column.fk_parent_column_id,

            fk_display_value_column_id: column.fk_display_value_column_id,

            fk_mm_model_id: column.fk_mm_model_id,
            fk_mm_child_column_id: column.fk_mm_child_column_id,
            fk_mm_parent_column_id: column.fk_mm_parent_column_id,
            fk_mm_child_order_column_id: column.fk_mm_child_order_column_id,
            fk_mm_parent_order_column_id: column.fk_mm_parent_order_column_id,

            ur: column.ur,
            dr: column.dr,

            fk_index_name: column.fk_index_name,
            fk_related_model_id: column.fk_related_model_id,

            virtual: column.virtual,
          });
          break;
        }
        case UITypes.QrCode: {
          insertArr.push(
            {
              fk_column_id: column.id,
              fk_qr_value_column_id: column.fk_qr_value_column_id,
            },
            ncMeta,
          );
          break;
        }
        case UITypes.Barcode: {
          insertArr.push({
            fk_column_id: column.id,
            fk_barcode_value_column_id: column.fk_barcode_value_column_id,
            barcode_format: column.barcode_format,
          });
          break;
        }
        case UITypes.Formula: {
          insertArr.push({
            fk_column_id: column.id,
            formula: column.formula,
            formula_raw: column.formula_raw,
            parsed_tree: column.parsed_tree,
          });
          break;
        }
        case UITypes.MultiSelect: {
          if (!column.colOptions?.options) {
            for (const [i, option] of column.dtxp?.split(',').entries() ||
              [].entries()) {
              insertArr.push({
                fk_column_id: column.id,
                title: option.replace(/^'/, '').replace(/'$/, ''),
                order: i + 1,
                color: selectColors[i % selectColors.length],
              });
            }
          } else {
            for (const [i, option] of column.colOptions.options.entries() ||
              [].entries()) {
              // Trim end of enum/set
              if (column.dt === 'enum' || column.dt === 'set') {
                option.title = option.title.trimEnd();
              }
              insertArr.push({
                color: selectColors[i % selectColors.length], // in case color is not provided
                ...extractProps(option, ['title', 'fk_column_id', 'color']),
                fk_column_id: column.id,
                order: i + 1,
              });
            }
          }
          break;
        }
        case UITypes.SingleSelect: {
          if (!column.colOptions?.options) {
            for (const [i, option] of column.dtxp?.split(',').entries() ||
              [].entries()) {
              insertArr.push({
                fk_column_id: column.id,
                title: option.replace(/^'/, '').replace(/'$/, ''),
                order: i + 1,
                color: selectColors[i % selectColors.length],
              });
            }
          } else {
            for (const [i, option] of column.colOptions.options.entries() ||
              [].entries()) {
              // Trim end of enum/set
              if (column.dt === 'enum' || column.dt === 'set') {
                option.title = option.title.trimEnd();
              }
              insertArr.push({
                color: selectColors[i % selectColors.length], // in case color is not provided
                ...extractProps(option, ['title', 'fk_column_id', 'color']),
                fk_column_id: column.id,
                order: i + 1,
              });
            }
          }
          break;
        }
        case UITypes.LongText: {
          if (column.meta?.[LongTextAiMetaProp] === true) {
            insertArr.push({
              fk_model_id: column.fk_model_id,
              fk_column_id: column.id,
              fk_integration_id: column.fk_integration_id,
              model: column.model,
              prompt: column.prompt,
              prompt_raw: column.prompt_raw,
              error: column.error,
            });
          }
          break;
        }
      }
    }

    // bulk insert column options
    for (const group of insertGroups.keys()) {
      switch (group) {
        case UITypes.SingleSelect:
        case UITypes.MultiSelect:
          await ncMeta.bulkMetaInsert(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_SELECT_OPTIONS,
            insertGroups.get(group),
          );
          break;

        case UITypes.Lookup:
          await ncMeta.bulkMetaInsert(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_LOOKUP,
            insertGroups.get(group),
          );
          break;

        case UITypes.Rollup:
          await ncMeta.bulkMetaInsert(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_ROLLUP,
            insertGroups.get(group),
          );
          break;
        case UITypes.Links:
        case UITypes.LinkToAnotherRecord:
          await ncMeta.bulkMetaInsert(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_RELATIONS,
            insertGroups.get(group),
          );
          break;
        case UITypes.QrCode:
          await ncMeta.bulkMetaInsert(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_QRCODE,
            insertGroups.get(group),
          );
          break;
        case UITypes.Barcode:
          await ncMeta.bulkMetaInsert(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_BARCODE,
            insertGroups.get(group),
          );
          break;
        case UITypes.Formula:
          await ncMeta.bulkMetaInsert(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_FORMULA,
            insertGroups.get(group),
          );
          break;
        case UITypes.LongText:
          await ncMeta.bulkMetaInsert(
            context.workspace_id,
            context.base_id,
            MetaTable.COL_LONG_TEXT,
            insertGroups.get(group),
          );
          break;
      }
    }
  }
}
