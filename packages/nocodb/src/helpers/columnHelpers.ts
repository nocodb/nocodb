import { customAlphabet } from 'nanoid';
import {
  AppEvents,
  getAvailableRollupForColumn,
  getAvailableRollupForUiType,
  isAllowedLmtTrackedField,
  isFieldTrackingLmbCol,
  isFieldTrackingLmtCol,
  isLinksOrLTAR,
  isMMOrMMLike,
  isRollupAggregatableColumn,
  isRollupFormulaTargetColumn,
  NcBaseError,
  OperationSource,
  parseProp,
  RelationTypes,
  ROLLUP_FORMULA_FUNCTION,
  SqlUiFactory,
  UITypes,
  validateFormulaAndExtractTreeWithType,
  WebhookActions,
} from 'nocodb-sdk';
import { pluralize, singularize } from 'inflection';
import { REGEXSTR_INTL_LETTER, REGEXSTR_NUMERIC_ARABIC } from 'nocodb-sdk';
import { NcError } from './ncError';
import type {
  BoolType,
  ColumnReqType,
  LookupColumnReqType,
  NcRequest,
  ParsedFormulaNode,
  RollupColumnReqType,
  TableType,
} from 'nocodb-sdk';
import type LinkToAnotherRecordColumn from '~/models/LinkToAnotherRecordColumn';
import type LookupColumn from '~/models/LookupColumn';
import type { NcContext } from '~/interface/config';
import type { RollupColumn, View } from '~/models';
import type { ColumnWebhookManager } from '~/utils/column-webhook-manager';
import type { LtarHmBtIds } from '~/services/columns.service.type';
import Model from '~/models/Model';
import { GridViewColumn, Source } from '~/models';
import { getRelatedModelMap } from '~/utils/getRelatedModelMap';
import validateParams from '~/helpers/validateParams';
import { getUniqueColumnAliasName } from '~/helpers/getUniqueName';
import Column from '~/models/Column';
import { DriverClient } from '~/utils/nc-config';
import Noco from '~/Noco';
import { META_COL_NAME } from '~/constants';
import { pluralizeTitle } from '~/helpers/pluralizeTitle';

export const randomID = customAlphabet(
  '1234567890abcdefghijklmnopqrstuvwxyz_',
  10,
);

// Creation-time hints for the reverse field of a self-referential link. They
// ride on the request `meta` and are never persisted.
export interface SelfLinkReverseField {
  visible?: boolean;
  title?: string;
}

// Reads the hints without mutating `meta`: the traced request is recorded
// after the method runs, and replay needs them intact.
export function splitSelfLinkReverseMeta<T extends Record<string, any>>(
  meta: T | null | undefined,
): { meta: T | null | undefined; reverseField: SelfLinkReverseField } {
  if (!meta || typeof meta !== 'object') return { meta, reverseField: {} };
  const {
    fk_self_link_reverse_visible,
    fk_self_link_reverse_title,
    ...rest
  } = meta as Record<string, any>;
  const title =
    typeof fk_self_link_reverse_title === 'string'
      ? fk_self_link_reverse_title.trim()
      : '';
  return {
    meta: rest as T,
    reverseField: {
      visible: !!fk_self_link_reverse_visible,
      ...(fk_self_link_reverse_visible && title ? { title } : {}),
    },
  };
}

export async function createHmAndBtColumn(
  context: NcContext,
  req: NcRequest,
  child: Model,
  parent: Model,
  childColumn: Column,
  childView?: View,
  type?: RelationTypes,
  alias?: string,
  fkColName?: string,
  virtual: BoolType = false,
  isSystemCol = false,
  columnMeta = null,
  isLinks = false,
  colExtra?: any,
  parentColumn?: Column,
  isCustom = false,
  columnWebhookManager?: ColumnWebhookManager,
  // Sandbox-replay only — pre-set IDs honored by `Column.insert` and ID
  // capture for the recording side. CE callers leave both undefined.
  idHints?: LtarHmBtIds,
  out?: LtarHmBtIds,
  // Self-referential links force the reverse (bt) column to a hidden system
  // field by default. When the user opts in at creation time, keep it visible.
  reverseField: SelfLinkReverseField = {},
) {
  let savedColumn: Column;
  let crossBaseProps: {
    fk_related_base_id?: string;
    fk_related_source_id?: string;
  } = {};

  // save bt column
  {
    const title = getUniqueColumnAliasName(
      await child.getColumns(),
      (type === 'bt' && alias) ||
        (parent.id === child.id && reverseField.title) ||
        `${parent.title}`,
    );

    // if parent and child are from different base then set cross base props
    if (parent.base_id !== child.base_id) {
      crossBaseProps = {
        fk_related_base_id: parent.base_id,
        fk_related_source_id: parent.id,
      };
    }

    const childRelCol = await Column.insert<LinkToAnotherRecordColumn>(
      { ...context, base_id: child.base_id },
      {
        ...(idHints?.childRelColId ? { id: idHints.childRelColId } : {}),
        title,

        fk_model_id: child.id,
        // ref_db_alias
        uidt: UITypes.LinkToAnotherRecord,
        type: 'bt',
        // db_type:

        fk_child_column_id: childColumn.id,
        fk_parent_column_id: parentColumn?.id || parent.primaryKey.id,
        fk_related_model_id: parent.id,

        ...crossBaseProps,

        // Match the hardcoded FK rules used by `relationCreate` in
        // ColumnsService so metadata reflects the real DB constraint and
        // downstream cascade logic (shouldCascadeLinkCleanup) works.
        dr: 'NO ACTION',
        ur: 'NO ACTION',

        virtual,
        readonly: colExtra?.readonly || false,
        // if self referencing treat it as system field to hide from ui,
        // unless the user opted to keep the reverse field visible
        system:
          isSystemCol || (parent.id === child.id && !reverseField.visible),
        fk_col_name: fkColName,
        fk_index_name: fkColName,
        ...(type === 'bt' ? colExtra : {}),
        // Custom links are always V1
        ...(isCustom ? { version: 1 } : {}),
        meta: {
          ...(colExtra?.meta || {}),
          custom: isCustom,
        },
      },
    );
    if (out) out.childRelColId = childRelCol.id;
    await columnWebhookManager?.addNewColumnById({
      columnId: childRelCol.id,
      action: WebhookActions.INSERT,
      context: {
        ...context,
        base_id: childRelCol.base_id,
      },
    });
    if (!isSystemCol)
      Noco.appHooksService.emit(AppEvents.COLUMN_CREATE, {
        table: child,
        column: childRelCol,
        columnId: childRelCol.id,
        req,
        context,
        columns: await child.getCachedColumns(),
      });
  }
  // save hm column
  {
    const title = getUniqueColumnAliasName(
      await parent.getColumns(),
      (type === 'hm' && alias) || pluralize(child.title),
    );
    const meta = {
      ...(columnMeta || {}),
      plural: columnMeta?.plural || pluralizeTitle(child.title),
      singular: columnMeta?.singular || singularize(child.title),
      custom: isCustom,
    };

    // if parent and child are from different base then set cross base props
    if (parent.base_id !== child.base_id) {
      crossBaseProps = {
        fk_related_base_id: child.base_id,
        fk_related_source_id: child.id,
      };
    }

    savedColumn = await Column.insert(
      { ...context, base_id: parent.base_id },
      {
        ...(idHints?.savedColumnId ? { id: idHints.savedColumnId } : {}),
        title,
        fk_model_id: parent.id,
        uidt: isLinks ? UITypes.Links : UITypes.LinkToAnotherRecord,
        type: 'hm',
        fk_target_view_id: childView?.id,
        fk_child_column_id: childColumn.id,
        fk_parent_column_id: parentColumn?.id || parent.primaryKey.id,
        fk_related_model_id: child.id,
        dr: 'NO ACTION',
        ur: 'NO ACTION',
        readonly: colExtra?.readonly || false,
        virtual,
        system: isSystemCol,
        fk_col_name: fkColName,
        fk_index_name: fkColName,
        meta,
        ...(type === 'hm' ? colExtra : {}),
        // Custom links are always V1
        ...(isCustom ? { version: 1 } : {}),
        ...crossBaseProps,
      },
    );
    if (out) out.savedColumnId = savedColumn.id;
    await columnWebhookManager?.addNewColumnById({
      columnId: savedColumn.id,
      action: WebhookActions.INSERT,
      context: {
        ...context,
        base_id: savedColumn.base_id,
      },
    });
    if (!isSystemCol)
      Noco.appHooksService.emit(AppEvents.COLUMN_CREATE, {
        table: parent,
        column: savedColumn,
        columnId: savedColumn.id,
        req: req,
        context,
        columns: await parent.getCachedColumns(),
      });
  }
  return savedColumn;
}

/**
 * Creates a column with a one-to-one (1:1) relationship.
 * @param {Model} child - The child model.
 * @param {Model} parent - The parent model.
 * @param {Column} childColumn - The child column.
 * @param {View} childView - The child column.
 * @param {RelationTypes} [type] - The type of relationship.
 * @param {string} [alias] - The alias for the column.
 * @param {string} [fkColName] - The foreign key column name.
 * @param {BoolType} [virtual=false] - Whether the column is virtual.
 * @param {boolean} [isSystemCol=false] - Whether the column is a system column.
 * @param {any} [columnMeta=null] - Metadata for the column.
 * @param {any} [colExtra] - Additional column parameters.
 */
export async function createOOColumn(
  context: NcContext,
  req: NcRequest,
  child: Model,
  parent: Model,
  childColumn: Column,
  childView?: View,
  type?: RelationTypes,
  alias?: string,
  fkColName?: string,
  virtual: BoolType = false,
  isSystemCol = false,
  columnMeta = null,
  colExtra?: any,
  parentColumn?: Column,
  isCustom = false,
  columnWebhookManager?: ColumnWebhookManager,
  // Sandbox-replay only — see `createHmAndBtColumn` for shape and rationale.
  idHints?: LtarHmBtIds,
  out?: LtarHmBtIds,
  // See `createHmAndBtColumn` — keep the self-referential reverse field visible
  // when the user opts in at creation time.
  reverseField: SelfLinkReverseField = {},
) {
  let savedColumn: Column;

  const childContext = { ...context, base_id: child.base_id };
  const parentContext = { ...context, base_id: parent.base_id };

  let crossBaseProps: {
    fk_related_base_id?: string;
    fk_related_source_id?: string;
  } = {};

  // save bt column
  {
    const title = getUniqueColumnAliasName(
      await child.getColumns(),
      (parent.id === child.id && reverseField.title) || `${parent.title}`,
    );

    // if parent and child are from different base then set cross base props
    if (parent.base_id !== child.base_id) {
      crossBaseProps = {
        fk_related_base_id: parent.base_id,
        fk_related_source_id: parent.id,
      };
    }

    const childRelCol = await Column.insert<LinkToAnotherRecordColumn>(
      childContext,
      {
        ...(idHints?.childRelColId ? { id: idHints.childRelColId } : {}),
        title,
        fk_model_id: child.id,
        // ref_db_alias
        uidt: UITypes.LinkToAnotherRecord,
        type: RelationTypes.ONE_TO_ONE,
        // Child View ID is given for relation from parent to child. not for child to parent
        fk_target_view_id: null,
        fk_child_column_id: childColumn.id,
        fk_parent_column_id: parentColumn?.id || parent.primaryKey.id,
        fk_related_model_id: parent.id,
        dr: 'NO ACTION',
        ur: 'NO ACTION',
        virtual,
        readonly: colExtra?.readonly || false,
        // if self referencing treat it as system field to hide from ui,
        // unless the user opted to keep the reverse field visible
        system:
          isSystemCol || (parent.id === child.id && !reverseField.visible),
        fk_col_name: fkColName,
        fk_index_name: fkColName,
        // ...(colExtra || {}),
        // Custom links are always V1
        ...(isCustom ? { version: 1 } : {}),
        meta: {
          ...(colExtra?.meta || {}),
          // one-to-one relation is combination of both hm and bt to identify table which have
          // foreign key column(similar to bt) we are adding a boolean flag `bt` under meta
          bt: true,
          custom: isCustom,
        },
        ...crossBaseProps,
      },
    );
    if (out) out.childRelColId = childRelCol.id;

    await columnWebhookManager?.addNewColumnById({
      columnId: childRelCol.id,
      action: WebhookActions.INSERT,
      context: {
        ...context,
        base_id: childRelCol.base_id,
      },
    });
    Noco.appHooksService.emit(AppEvents.COLUMN_CREATE, {
      table: child,
      column: childRelCol,
      columnId: childRelCol.id,
      req,
      context: childContext,
      columns: await child.getCachedColumns(),
    });
  }
  // save hm column
  {
    const title = getUniqueColumnAliasName(
      await parent.getColumns(),
      alias || child.title,
    );

    // if parent and child are from different base then set cross base props
    if (parent.base_id !== child.base_id) {
      crossBaseProps = {
        fk_related_base_id: child.base_id,
        fk_related_source_id: child.id,
      };
    }

    // remove bt flag from meta as it have to be on child column
    if (columnMeta?.bt) {
      delete columnMeta.bt;
    }

    const meta = {
      ...(columnMeta || {}),
      plural: columnMeta?.plural || pluralizeTitle(child.title),
      singular: columnMeta?.singular || singularize(child.title),
      custom: isCustom,
    };

    savedColumn = await Column.insert(parentContext, {
      ...(idHints?.savedColumnId ? { id: idHints.savedColumnId } : {}),
      title,
      fk_model_id: parent.id,
      uidt: UITypes.LinkToAnotherRecord,
      type: 'oo',
      fk_target_view_id: childView?.id,
      fk_child_column_id: childColumn.id,
      fk_parent_column_id: parentColumn?.id || parent.primaryKey.id,
      fk_related_model_id: child.id,
      dr: 'NO ACTION',
      ur: 'NO ACTION',
      virtual,
      system: isSystemCol,
      fk_col_name: fkColName,
      fk_index_name: fkColName,
      meta,
      readonly: colExtra?.readonly || false,
      // Custom links are always V1
      ...(isCustom ? { version: 1 } : {}),
      ...crossBaseProps,
      ...(colExtra || {}),
    });
    if (out) out.savedColumnId = savedColumn.id;

    await columnWebhookManager?.addNewColumnById({
      columnId: savedColumn.id,
      action: WebhookActions.INSERT,
      context: {
        ...context,
        base_id: savedColumn.base_id,
      },
    });
    Noco.appHooksService.emit(AppEvents.COLUMN_CREATE, {
      table: parent,
      column: savedColumn,
      columnId: savedColumn.id,
      req,
      context: parentContext,
      columns: await parent.getCachedColumns(),
    });
  }
  return savedColumn;
}

export async function validateRollupPayload(
  context: NcContext,
  // `title` keeps any column request assignable; the rest is what a rollup reads
  payload: Pick<
    RollupColumnReqType,
    | 'title'
    | 'fk_relation_column_id'
    | 'fk_rollup_column_id'
    | 'rollup_function'
    | 'rollup_formula'
  > & { parsed_tree?: ParsedFormulaNode | null; meta?: unknown },
  ncMeta = Noco.ncMeta,
) {
  validateParams(
    [
      'title',
      'fk_relation_column_id',
      'fk_rollup_column_id',
      'rollup_function',
    ],
    payload,
    context,
  );

  const column = await Column.get(
    context,
    { colId: payload.fk_relation_column_id },
    ncMeta,
  );

  if (!column) {
    NcError.get(context).relationFieldNotFound(payload.fk_relation_column_id);
  }

  if (!isLinksOrLTAR(column)) {
    NcError.get(context).badRequest(
      `A rollup must aggregate through a link field, but "${column.title}" is ${column.uidt}.`,
    );
  }

  const relation = await column.getColOptions<LinkToAnotherRecordColumn>(
    ncMeta,
  );

  if (!relation) {
    NcError.get(context).relationFieldNotFound(payload.fk_relation_column_id);
  }

  const { refContext } = relation.getRelContext();

  let relatedColumn: Column;
  const relationType = isMMOrMMLike(column) ? 'mm' : relation.type;
  switch (relationType) {
    case 'hm':
      relatedColumn = await Column.get(
        refContext,
        { colId: relation.fk_child_column_id },
        ncMeta,
      );
      break;
    case 'mm':
    case 'bt':
      relatedColumn = await Column.get(
        refContext,
        { colId: relation.fk_parent_column_id },
        ncMeta,
      );
      break;
    case 'oo':
      relatedColumn = await Column.get(
        refContext,
        {
          colId: column.meta?.bt
            ? relation.fk_parent_column_id
            : relation.fk_child_column_id,
        },
        ncMeta,
      );
      break;
    default:
      NcError.get(context).unSupportedRelation(relationType);
  }

  // e.g. a hidden junction link, whose far side isn't a table of its own
  if (!relatedColumn) {
    NcError.get(context).badRequest(
      `"${column.title}" can't be rolled up: its linked table could not be resolved.`,
    );
  }

  const relatedTable = await relatedColumn.getModel(ncMeta);
  // the hidden links into a many-to-many junction table
  if (relatedTable?.mm) {
    NcError.get(context).badRequest(
      `"${column.title}" links to a junction table and can't be rolled up.`,
    );
  }
  const relatedTableColumns = await relatedTable.getColumns(ncMeta);

  const rollupColumn = relatedTableColumns.find(
    (c) => c.id === payload.fk_rollup_column_id,
  );

  if (!rollupColumn)
    NcError.get(context).badRequest('Rollup column not found in related table');

  // Rolling up a link/lookup/barcode-style column would build SQL against a
  // column that doesn't physically exist, breaking every read of the table.
  // A formula rollup also reads links (counts) and flattens lookups.
  const isFormula = payload.rollup_function === ROLLUP_FORMULA_FUNCTION;
  if (
    isFormula
      ? !isRollupFormulaTargetColumn(rollupColumn)
      : !isRollupAggregatableColumn(rollupColumn)
  ) {
    const aggregatable = relatedTableColumns
      .filter(
        (c) =>
          !c.system &&
          isRollupAggregatableColumn(c) &&
          getAvailableRollupForUiType(c.uidt).length,
      )
      .map((c) => c.title);

    NcError.get(context).badRequest(
      `Field "${rollupColumn.title}" (${rollupColumn.uidt}) in "${relatedTable.title}" cannot be aggregated by a rollup.` +
        (aggregatable.length
          ? ` Aggregatable fields are: ${aggregatable.join(', ')}.`
          : ''),
    );
  }

  if (isFormula) {
    if (!payload.rollup_formula?.trim()) {
      NcError.get(context).badRequest(
        'A formula rollup needs a formula over `values`, e.g. SUM(values)',
      );
    }
    const relatedModels = await getRelatedModelMap(
      refContext,
      relatedTable,
      ncMeta,
    );
    const source = await Source.get(
      refContext,
      relatedTable.source_id,
      false,
      ncMeta,
    );
    try {
      payload.parsed_tree = await validateFormulaAndExtractTreeWithType({
        formula: payload.rollup_formula,
        columns: [],
        clientOrSqlUi: SqlUiFactory.create({ client: source?.type }),
        // the map follows links and lookups only, not a rollup's own link
        getMeta: async (metaContext, { id }) => {
          const mapped = relatedModels.get(id);
          if (mapped) return mapped;
          const related = await Model.get(metaContext, id, false, ncMeta);
          await related?.getColumns(ncMeta);
          return related;
        },
        rollup: {
          valuesColumn: rollupColumn,
          valuesColumns: relatedTableColumns,
        },
      });
    } catch (e) {
      // as formula fields: an NcError passes through, the rest (incl. the
      // parser's syntax errors) is the formula's fault
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      NcError.get(context).formulaError(e.message);
    }
    return;
  }

  // switching back from a formula rollup drops its formula and result format
  payload.rollup_formula = null;
  payload.parsed_tree = null;
  if (payload.meta && typeof payload.meta === 'object') {
    const {
      display_type: _type,
      display_column_meta: _meta,
      ...meta
    } = payload.meta as Record<string, unknown>;
    payload.meta = meta;
  }

  // a rollup target aggregates as its result type (sum of a text or date
  // result would fail every read)
  if (rollupColumn.uidt === UITypes.Rollup) {
    await rollupColumn.getColOptions(ncMeta);
  }
  const availableFunctions =
    rollupColumn.uidt === UITypes.Rollup
      ? getAvailableRollupForColumn(rollupColumn)
      : getAvailableRollupForUiType(rollupColumn.uidt);
  if (!availableFunctions.includes(payload.rollup_function)) {
    NcError.get(context).badRequest(
      `Rollup function (${payload.rollup_function}) not available for type (${rollupColumn.uidt})`,
    );
  }
}

export async function validateLookupPayload(
  context: NcContext,
  payload: ColumnReqType,
  columnId?: string,
) {
  validateParams(
    ['title', 'fk_relation_column_id', 'fk_lookup_column_id'],
    payload,
    context,
  );

  const column = await Column.get(context, {
    colId: (payload as LookupColumnReqType).fk_relation_column_id,
  });

  if (!column) {
    NcError.get(context).relationFieldNotFound(
      (payload as LookupColumnReqType).fk_relation_column_id,
    );
  }

  if (!isLinksOrLTAR(column)) {
    NcError.get(context).badRequest(
      `Lookup relation field '${column.title}' must be a Link field, but it is ${column.uidt}`,
    );
  }

  const relation = await column.getColOptions<LinkToAnotherRecordColumn>();

  if (!relation) {
    NcError.get(context).relationFieldNotFound(
      (payload as LookupColumnReqType).fk_relation_column_id,
    );
  }

  const { refContext } = relation.getRelContext();

  // check for circular reference; each hop resolves in its own relation's base
  if (columnId) {
    if (columnId === (payload as LookupColumnReqType).fk_lookup_column_id)
      NcError.get(context).badRequest('Circular lookup reference not allowed');

    let next = await Column.get(refContext, {
      colId: (payload as LookupColumnReqType).fk_lookup_column_id,
    });
    const visited = new Set<string>();
    while (next?.uidt === UITypes.Lookup && !visited.has(next.id)) {
      visited.add(next.id);
      const lkCol = await next.getColOptions<LookupColumn>();
      if (!lkCol) break;
      if (columnId === lkCol.fk_lookup_column_id)
        NcError.get(context).badRequest(
          'Circular lookup reference not allowed',
        );
      next = await lkCol.getLookupColumn();
    }
  }

  let relatedColumn: Column;
  const relationType = isMMOrMMLike(column) ? 'mm' : relation.type;
  switch (relationType) {
    case 'hm':
      relatedColumn = await Column.get(refContext, {
        colId: relation.fk_child_column_id,
      });
      break;
    case 'mm':
    case 'bt':
      relatedColumn = await Column.get(refContext, {
        colId: relation.fk_parent_column_id,
      });
      break;
    case 'oo':
      relatedColumn = await Column.get(refContext, {
        colId: column.meta?.bt
          ? relation.fk_parent_column_id
          : relation.fk_child_column_id,
      });
      break;
  }

  const relatedTable = await relatedColumn.getModel();
  if (
    !(await relatedTable.getColumns()).find(
      (c) => c.id === (payload as LookupColumnReqType).fk_lookup_column_id,
    )
  )
    NcError.get(context).badRequest('Lookup column not found in related table');
}

export const validateRequiredField = (
  payload: Record<string, any>,
  requiredProps: string[],
) => {
  return requiredProps.every(
    (prop) =>
      prop in payload && payload[prop] !== undefined && payload[prop] !== null,
  );
};

// generate unique foreign key constraint name for foreign key
export const generateFkName = (parent: TableType, child: TableType) => {
  // generate a unique constraint name by taking first 10 chars of parent and child table name (by replacing all non word chars with _)
  // and appending a random string of 15 chars maximum length.
  // In database constraint name can be upto 64 chars and here we are generating a name of maximum 40 chars
  const constraintName = `fk_${parent.table_name
    .replace(/\W+/g, '_')
    .slice(0, 10)}_${child.table_name
    .replace(/\W+/g, '_')
    .slice(0, 10)}_${randomID()}`;
  return constraintName;
};

// Generate unique index name for custom link based on table title and column name
export const generateIndexNameForCustomLink = (
  tableTitle: string,
  columnName: string,
) => {
  // sanitize and shorten tableTitle and columnName (max 10 chars each)
  const sanitizedTable = tableTitle.replace(/\W+/g, '_').slice(0, 10);
  const sanitizedColumn = columnName.replace(/\W+/g, '_').slice(0, 10);

  // max length 40 chars, prefix with "idx_" to indicate index name
  const indexName = `idx_${sanitizedTable}_${sanitizedColumn}_${randomID()}`;

  return indexName;
};

export async function populateRollupForLTAR({
  context,
  column,
  columnMeta,
  alias,
}: {
  context: NcContext;
  column: Column;
  columnMeta?: any;
  alias?: string;
}) {
  const model = await column.getModel();

  const views = await model.getViews();

  const relatedModel = await column
    .getColOptions<LinkToAnotherRecordColumn>()
    .then((colOpt) => colOpt.getRelatedTable());
  await relatedModel.getColumns();
  const pkId =
    relatedModel.primaryKey?.id || (await relatedModel.getColumns())[0]?.id;

  const meta = {
    plural: columnMeta?.plural || pluralizeTitle(relatedModel.title),
    singular: columnMeta?.singular || singularize(relatedModel.title),
  };

  await Column.insert<RollupColumn>(context, {
    uidt: UITypes.Links,
    title: getUniqueColumnAliasName(
      await model.getColumns(),
      alias || `${relatedModel.title} Count`,
    ),
    fk_rollup_column_id: pkId,
    fk_model_id: model.id,
    rollup_function: 'count',
    fk_relation_column_id: column.id,
    meta,
  });

  const viewCol = await GridViewColumn.list(context, views[0].id).then((cols) =>
    cols.find((c) => c.fk_column_id === column.id),
  );
  await GridViewColumn.update(context, viewCol.id, { show: false });
}

export const sanitizeColumnName = (name: string, sourceType?: DriverClient) => {
  if (
    process.env.NC_DATABASE_COLUMN_NAME_SANITIZE_ENABLED === 'false' ||
    process.env.NC_SANITIZE_COLUMN_NAME === 'false'
  )
    return name;
  let columnName = name.replace(
    new RegExp(`[^${REGEXSTR_INTL_LETTER}${REGEXSTR_NUMERIC_ARABIC}_]`, 'g'),
    '_',
  );

  // if column name only contains _ then return as 'field'
  if (/^_+$/.test(columnName)) columnName = 'field';

  if (sourceType) {
    if (sourceType === DriverClient.DATABRICKS) {
      // databricks column name should be lowercase
      columnName = columnName.toLowerCase();
    }
  }

  return columnName;
};

/**
 * Validates the `meta.fields_mode === 'specific'` configuration of a
 * LastModifiedTime/LastModifiedBy column: the table must have a row-meta
 * column (EE + PG internal tables only) and every tracked id must resolve
 * to a trackable (user-editable, incl. links) column. No-op for any other
 * column/meta.
 */
export const validateLmtTrackedFields = (
  context: NcContext,
  {
    columnBody,
    columns,
    allowEmptyTrackedSet = false,
    existingTrackedIds = [],
  }: {
    columnBody: { uidt?: string; meta?: any; tracked_field_ids?: string[] };
    columns: Column[];
    /**
     * Ids already tracked by this column. They are accepted without resolving:
     * a tracked field that has been trashed stays in the set so restoring it
     * resumes tracking, and the field editor round-trips the set verbatim —
     * rejecting it would make the column unsaveable until the field comes back.
     * Ids being added still have to resolve.
     */
    existingTrackedIds?: string[];
    /**
     * Import only: a tracked set whose columns all failed to resolve stays
     * `specific` with zero entries, so the column keeps reading NULL instead
     * of degrading to `all` and surfacing the row's `updated_at`.
     */
    allowEmptyTrackedSet?: boolean;
  },
) => {
  if (
    columnBody.uidt !== UITypes.LastModifiedTime &&
    columnBody.uidt !== UITypes.LastModifiedBy
  )
    return;
  const meta = parseProp(columnBody.meta);
  if (meta?.fields_mode !== 'specific') return;

  const ncError = NcError.get(context);

  if (!columns.find((c) => c.uidt === UITypes.Meta)) {
    ncError.badRequest(
      'Tracking specific fields is not supported for this table',
    );
  }

  const trackedIds = columnBody.tracked_field_ids;
  if (
    !Array.isArray(trackedIds) ||
    (!trackedIds.length && !allowEmptyTrackedSet)
  ) {
    ncError.badRequest('At least one field to track is required');
  }

  const alreadyTracked = new Set(existingTrackedIds);
  for (const id of trackedIds) {
    const tracked = columns.find((c) => c.id === id);
    if (!tracked) {
      if (alreadyTracked.has(id)) continue;
      ncError.fieldNotFound(id);
    }
    if (!isAllowedLmtTrackedField(tracked)) {
      ncError.badRequest(
        `Field '${tracked.title}' cannot be tracked by a last modified time field`,
      );
    }
  }
};

// if column is an alias column then return the original column
// for example CreatedTime is an alias column for CreatedTime system column
export const getRefColumnIfAlias = async (
  context: NcContext,
  column: Column,
  columns?: Column[],
) => {
  if (!column) return null;
  if (
    !(
      [
        UITypes.CreatedTime,
        UITypes.LastModifiedTime,
        UITypes.CreatedBy,
        UITypes.LastModifiedBy,
      ] as UITypes[]
    ).includes(column.uidt)
  )
    return column;

  // a LastModifiedTime/LastModifiedBy column tracking specific fields is
  // not an alias of the system updated_at/updated_by column — its value is
  // computed from the row-meta column, so callers must keep the original
  // column (and its meta) intact
  if (isFieldTrackingLmtCol(column) || isFieldTrackingLmbCol(column))
    return column;

  return (
    (
      columns ||
      (await Column.list(context, { fk_model_id: column.fk_model_id }))
    ).find((c) => c.system && c.uidt === column.uidt) || column
  );
};

export const travelLookupColumn = async ({
  column,
}: {
  context: NcContext;
  column: Column;
}): Promise<Column | null> => {
  const lookupColOptions = await column.getColOptions<LookupColumn>();
  if (lookupColOptions?.error) return null;

  const relationColumn = await lookupColOptions.getRelationColumn();
  if (!relationColumn) return null;

  const relationColOptions =
    await relationColumn.getColOptions<LinkToAnotherRecordColumn>();
  const { refContext } = relationColOptions.getRelContext();

  const targetColumn = await Column.get(refContext, {
    colId: lookupColOptions.fk_lookup_column_id,
  });

  if (!targetColumn) return null;

  if (targetColumn.uidt === UITypes.Lookup) {
    return travelLookupColumn({
      context: refContext,
      column: targetColumn,
    });
  } else {
    return targetColumn;
  }
};

export const getMMColumnNames = (parent: Model, child: Model) => {
  const parentCn = `${parent.table_name.slice(0, 30)}_id`;
  let childCn = `${child.table_name.slice(0, 30)}_id`;

  // handle duplicate column names in self referencing tables or if first 30 characters are same
  if (parentCn === childCn) {
    childCn = `${child.table_name.slice(0, 29)}1_id`;
  }

  return {
    parentCn,
    childCn,
  };
};

export const TableSystemColumns = (isMetaColSupport = false, isMeta = true) => [
  {
    column_name: 'id',
    title: 'Id',
    uidt: UITypes.ID,
    allowNonSystem: false,
    system: false,
  },
  {
    column_name: 'created_at',
    title: 'CreatedAt',
    uidt: UITypes.CreatedTime,
    allowNonSystem: true,
    system: true,
  },
  {
    column_name: 'updated_at',
    title: 'UpdatedAt',
    uidt: UITypes.LastModifiedTime,
    allowNonSystem: true,
    system: true,
  },
  {
    column_name: 'created_by',
    title: 'nc_created_by',
    uidt: UITypes.CreatedBy,
    allowNonSystem: true,
    system: true,
  },
  {
    column_name: 'updated_by',
    title: 'nc_updated_by',
    uidt: UITypes.LastModifiedBy,
    allowNonSystem: true,
    system: true,
  },
  {
    column_name: 'nc_order',
    title: 'nc_order',
    uidt: UITypes.Order,
    allowNonSystem: false,
    system: true,
  },
  ...(isMeta
    ? [
        {
          column_name: '__nc_deleted',
          title: '__nc_deleted',
          uidt: UITypes.Deleted,
          allowNonSystem: false,
          system: true,
        },
      ]
    : []),
  ...(isMetaColSupport
    ? [
        {
          column_name: META_COL_NAME,
          title: META_COL_NAME,
          uidt: UITypes.Meta,
          allowNonSystem: false,
          system: true,
        },
      ]
    : []),
];

export { OperationSource };

export const deleteColumnSystemPropsFromRequest = (
  col: any,
  opts?: { operationSource?: OperationSource },
) => {
  // remove all properties not in documentations
  delete col.np;
  delete col.ns;
  delete col.clen;
  delete col.cop;
  delete col.pk;
  delete col.rqd;
  delete col.un;
  delete col.ai;
  delete col.cc;
  delete col.csn;
  // dtxs is scale, used in decimal uidt
  // delete col.dtxs;
  delete col.au;
  delete col.validate;

  delete col.dt;
  delete col.dtx;
  // Reads sign an Attachment default, which no write ever checks.
  if (col.uidt === UITypes.Attachment) delete col.cdf;
  switch (opts?.operationSource) {
    case OperationSource.AT_IMPORT: {
      const isNcRecordColumn =
        col.system && ['ncRecordId', 'ncRecordHash'].includes(col.title);
      if (!isNcRecordColumn) {
        delete col.system;
      }
      break;
    }
    case OperationSource.SYNC: {
      // table-sync flags its Remote*/Sync* metadata columns as system so they
      // hide behind the "Show system fields" toggle. Honor the caller's
      // `system` flag here instead of stripping it.
      break;
    }
    default: {
      delete col.system;
    }
  }
};

// get the reverse type of the relation
export const getRevType = (type: RelationTypes) => {
  switch (type) {
    case RelationTypes.BELONGS_TO:
      return RelationTypes.HAS_MANY;
    case RelationTypes.HAS_MANY:
      return RelationTypes.BELONGS_TO;
    case RelationTypes.MANY_TO_ONE:
      return RelationTypes.ONE_TO_MANY;
    case RelationTypes.ONE_TO_MANY:
      return RelationTypes.MANY_TO_ONE;
  }

  return type;
};
