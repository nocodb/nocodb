import { Logger } from '@nestjs/common';
import {
  AuditOperationSubTypes,
  isDeletedCol,
  isLinksOrLTAR,
  isLinkV2,
  isMMOrMMLike,
  RelationTypes,
} from 'nocodb-sdk';
import { extractCorrespondingLinkColumn } from './BaseModelSqlv2/add-remove-links';
import type { NcContext, NcRequest } from 'nocodb-sdk';
import type { LinkToAnotherRecordColumn } from '~/models';
import type { IBaseModelSqlV2 } from '~/db/IBaseModelSqlV2';
import type { Knex } from 'knex';
import type { Column } from '~/models';
import {
  deletedColValue,
  displayValueMapKey,
  touchedLinkColumnIds,
} from '~/helpers/dbHelpers';
import { Model } from '~/models';
import { RelationUpdateWebhookHandler } from '~/db/relation-update-webhook-handler';
import { NcError } from '~/helpers/catchError';
import {
  _wherePk,
  getCompositePkValue,
  getOppositeRelationType,
} from '~/helpers/dbHelpers';

const logger = new Logger('RelationManager');

interface AuditUpdateLog {
  pkValue?: Record<string, any>;
  rowId: unknown;
  refRowId?: unknown;
  displayValue?: unknown;
  refDisplayValue?: unknown;
  opSubType:
    | AuditOperationSubTypes.LINK_RECORD
    | AuditOperationSubTypes.UNLINK_RECORD;
  type: RelationTypes;
  direction: 'parent_child' | 'child_parent';
}

interface AuditUpdateObj extends AuditUpdateLog {
  columnTitle: string;
  refColumnTitle?: string;
  columnId: string;
  req: NcRequest;
  model: Model;
  refModel?: Model;
}

export class RelationManager {
  constructor(
    private relationContext: {
      baseModel: IBaseModelSqlV2;
      relationColumn: Column<any>;
      relationColOptions: LinkToAnotherRecordColumn;
      childTn: string | Knex.Raw<any>;
      childColumn: Column<any>;
      childTable: Model;
      childBaseModel: IBaseModelSqlV2;
      parentTn: string | Knex.Raw<any>;
      parentColumn: Column<any>;
      parentTable: Model;
      parentBaseModel: IBaseModelSqlV2;
      childId: any;
      parentId: any;
      parentContext: NcContext;
      childContext: NcContext;
      mmContext: NcContext;
      refContext: NcContext;
    },
  ) {}

  protected auditUpdateObj: AuditUpdateLog[] = [];

  getRelationContext() {
    return this.relationContext;
  }

  // Returns the LTAR display column override for `model`. Forwards to the
  // BaseModelSqlv2 instance which caches per (ltarColumn, model) for the
  // request — so multiple RelationManagers in the same bulk request don't
  // each pay extractCorrespondingLinkColumn + getColOptions from cold.
  protected async getDisplayColForModel(
    model: Model,
  ): Promise<Column | undefined> {
    return this.relationContext.baseModel.getLtarDisplayColumnOverride(
      this.relationContext.relationColumn,
      model,
    );
  }

  // for M2M and Belongs to relation, the relation stored in column option is reversed
  // parent become child, child become parent from the viewpoint of col options
  // In v2 we use junction table and it act like MM so we treat it as reversed relation as well
  static isRelationReversed(
    relationColumn: Column<any>,
    colOptions: LinkToAnotherRecordColumn,
  ) {
    const isBelongsTo =
      colOptions.type === RelationTypes.BELONGS_TO || relationColumn.meta?.bt;
    const reversed =
      isLinkV2(relationColumn) ||
      isBelongsTo ||
      colOptions.type === RelationTypes.MANY_TO_MANY;
    return reversed;
  }

  static async getRelationManager(
    baseModel: IBaseModelSqlV2,
    colId: string,
    id: {
      rowId: any;
      childId: any;
    },
  ) {
    await baseModel.model.getColumns();
    const column = baseModel.model.columnsById[colId];

    if (!column || !isLinksOrLTAR(column.uidt))
      NcError.get(baseModel.context).fieldNotFound(colId);

    const colOptions = await column.getColOptions<LinkToAnotherRecordColumn>();

    const { parentContext, childContext, refContext, mmContext } =
      await colOptions.getParentChildContext();

    const childColumn = await colOptions.getChildColumn();
    const parentColumn = await colOptions.getParentColumn();

    const parentTable = await parentColumn.getModel();
    const childTable = await childColumn.getModel();

    await childTable.getColumns();
    await parentTable.getColumns();

    const parentBaseModel = await Model.getBaseModelSQL(parentContext, {
      model: parentTable,
      dbDriver: baseModel.dbDriver,
    });

    const childBaseModel = await Model.getBaseModelSQL(childContext, {
      dbDriver: baseModel.dbDriver,
      model: childTable,
    });

    const reversed = RelationManager.isRelationReversed(column, colOptions);

    return new RelationManager({
      baseModel,
      relationColumn: column,
      relationColOptions: colOptions,
      childTn: childBaseModel.getTnPath(childTable),
      childColumn,
      childTable,
      childBaseModel,
      parentTn: parentBaseModel.getTnPath(parentTable),
      parentColumn,
      parentTable,
      parentBaseModel,
      childId: reversed ? id.rowId : id.childId,
      parentId: reversed ? id.childId : id.rowId,
      parentContext,
      childContext,
      refContext,
      mmContext,
    });
  }

  async getHmOrOoChildRow() {
    const {
      childBaseModel: baseModel,
      childTn,
      childColumn,
      childTable,
      childId,
    } = this.relationContext;
    return await baseModel.execAndParse(
      baseModel
        .dbDriver(childTn)
        .select(
          ...new Set(
            [childColumn, ...childTable.primaryKeys].map(
              (col) => `${childTable.table_name}.${col.column_name}`,
            ),
          ),
        )
        .where(_wherePk(childTable.primaryKeys, childId)),
      null,
      { raw: true, first: true },
    );
  }

  /**
   * Get related rows through the junction table for v2 links.
   * Returns only PK columns from the parent table (not SELECT *).
   * F4 fix: select only primary keys instead of all columns.
   */
  async getLinkV2RelatedRowPks() {
    const {
      childTable,
      childBaseModel,
      childTn,
      childColumn,
      childId,
      parentBaseModel,
      parentTn,
      parentColumn,
      parentTable,
      relationColOptions,
      mmContext,
    } = this.relationContext;

    const vChildCol = await relationColOptions.getMMChildColumn();
    const vParentCol = await relationColOptions.getMMParentColumn();
    const vTable = await relationColOptions.getMMModel();

    const assocBaseModel = await Model.getBaseModelSQL(mmContext, {
      model: vTable,
      dbDriver: childBaseModel.dbDriver,
    });

    const vTn = assocBaseModel.getTnPath(vTable);

    // Select only PK columns instead of parentTn.*
    const pkColumns = parentTable.primaryKeys.map(
      (pk) => `${parentTn}.${pk.column_name}`,
    );

    return await parentBaseModel.execAndParse(
      parentBaseModel
        .dbDriver(parentTn)
        .select(...pkColumns)
        .join(
          vTn,
          `${vTn}.${vParentCol.column_name}`,
          `${parentTn}.${parentColumn.column_name}`,
        )
        .where({
          [`${vTn}.${vChildCol.column_name}`]: childBaseModel
            .dbDriver(childTn)
            .select(childColumn.column_name)
            .where(_wherePk(childTable.primaryKeys, childId))
            .first(),
        }),
      null,
      { raw: true },
    );
  }

  async getHmOrOoChildLinkedWithParent() {
    const {
      childBaseModel: baseModel,
      childTn,
      childTable,
      parentTn,
      childColumn,
      parentColumn,
      parentTable,
      parentId,
    } = this.relationContext;
    const qb = baseModel.dbDriver(childTn).where({
      [childColumn.column_name]: baseModel.dbDriver.from(
        baseModel
          .dbDriver(parentTn)
          .select(parentColumn.column_name)
          .where(_wherePk(parentTable.primaryKeys, parentId))
          .first()
          .as('___cn_alias'),
      ),
    });

    // Exclude soft-deleted rows — they should not block new OO links.
    const softDeleteCol = childTable.columns?.find((c) => isDeletedCol(c));
    if (softDeleteCol) {
      const notDeletedValue = deletedColValue(baseModel, false);
      qb.where(function () {
        this.whereNull(softDeleteCol.column_name).orWhere(
          softDeleteCol.column_name,
          notDeletedValue,
        );
      });
    }

    return await baseModel.execAndParse(qb, null, { raw: true, first: true });
  }

  /**
   * Resolve junction table metadata shared across v2 operations.
   * F5 fix: resolve once, reuse across operations instead of per-row.
   */
  private async resolveJunctionMeta() {
    const {
      relationColOptions: colOptions,
      baseModel,
      mmContext,
    } = this.relationContext;

    const vChildCol = await colOptions.getMMChildColumn();
    const vParentCol = await colOptions.getMMParentColumn();
    const vTable = await colOptions.getMMModel();
    // Read here, not inside the link transaction: a CE SQLite base has one
    // connection, so a meta read there waits for the transaction to end.
    const childOrderCol = await colOptions.getMMChildOrderColumn();
    const parentOrderCol = await colOptions.getMMParentOrderColumn();

    const assocBaseModel = await Model.getBaseModelSQL(mmContext, {
      model: vTable,
      dbDriver: baseModel.dbDriver,
    });

    const vTn = assocBaseModel.getTnPath(vTable);

    return {
      vChildCol,
      vParentCol,
      childOrderCol,
      parentOrderCol,
      vTable,
      assocBaseModel,
      vTn,
    };
  }

  /**
   * Per-link ordering for v2 junctions carrying Order columns: compute the
   * append-at-end order value(s) for the single new junction row this addChild
   * inserts. childOrderCol partitions by vChildCol (the child-side FK) and
   * parentOrderCol by vParentCol (the parent-side FK) — each new row lands after
   * the current max within its own partition. Mirrors the batch logic in
   * add-remove-links `addLinks` for the single-row (v1 mm API) path. Returns an
   * empty object for v1 links / external junctions (no Order columns).
   */
  private async computeJunctionAppendOrder(params: {
    runner: any;
    vTn: string | Knex.Raw;
    vChildCol: Column;
    vParentCol: Column;
    childOrderCol: Column | null;
    parentOrderCol: Column | null;
  }): Promise<Record<string, number>> {
    const {
      parentColumn,
      childColumn,
      parentTable,
      childTable,
      parentTn,
      childTn,
      parentId,
      childId,
    } = this.relationContext;
    const {
      runner,
      vTn,
      vChildCol,
      vParentCol,
      childOrderCol,
      parentOrderCol,
    } = params;

    const out: Record<string, number> = {};
    if (!childOrderCol && !parentOrderCol) return out;

    if (childOrderCol) {
      const childValSub = runner(childTn)
        .select(childColumn.column_name)
        .where(_wherePk(childTable.primaryKeys, childId))
        .first();
      const res = await runner(vTn)
        .max(`${childOrderCol.column_name} as m`)
        .where(vChildCol.column_name, childValSub)
        .first();
      out[childOrderCol.column_name] = (Number(res?.m ?? 0) || 0) + 1;
    }
    if (parentOrderCol) {
      const parentValSub = runner(parentTn)
        .select(parentColumn.column_name)
        .where(_wherePk(parentTable.primaryKeys, parentId))
        .first();
      const res = await runner(vTn)
        .max(`${parentOrderCol.column_name} as m`)
        .where(vParentCol.column_name, parentValSub)
        .first();
      out[parentOrderCol.column_name] = (Number(res?.m ?? 0) || 0) + 1;
    }
    return out;
  }

  /**
   * Batch delete junction rows by a filter column value (using a subquery).
   * Returns the FK pairs that were deleted for audit log generation.
   *
   * F3 fix: single SELECT + single DELETE instead of N removeChild calls.
   */
  private async batchDeleteJunctionRows(
    trx: Knex.Transaction,
    params: {
      vTn: string | Knex.Raw;
      vChildCol: Column;
      vParentCol: Column;
      filterColName: string;
      filterSubquery: Knex.QueryBuilder;
      execQb?: (
        qb: Knex.QueryBuilder | string,
        opts?: { first?: boolean },
      ) => Promise<any>;
      /** Table + path for the "other side" of the junction — used to skip soft-deleted rows */
      otherSideTable?: Model;
      otherSideColName?: string;
      otherSideTn?: string | Knex.Raw;
    },
  ): Promise<Array<{ childFk: any; parentFk: any }>> {
    const {
      vTn,
      vChildCol,
      vParentCol,
      filterColName,
      filterSubquery,
      execQb,
      otherSideTable,
      otherSideColName,
      otherSideTn,
    } = params;

    // 1. SELECT existing junction rows (just FK columns)
    const selectQb = trx(vTn)
      .select(vChildCol.column_name, vParentCol.column_name)
      .where(filterColName, filterSubquery);
    const existingRows = execQb ? await execQb(selectQb) : await selectQb;

    if (existingRows.length === 0) {
      return [];
    }

    // 2. DELETE — skip rows where the other side is soft-deleted so that the
    //    junction entry is preserved for restore conflict detection.
    const deleteQb = trx(vTn).where(filterColName, filterSubquery);
    const softDeleteCol = otherSideTable?.columns?.find((c) => isDeletedCol(c));
    if (softDeleteCol && otherSideColName && otherSideTn) {
      deleteQb.whereNotExists(
        trx(otherSideTn)
          .select(1)
          .where(softDeleteCol.column_name, deletedColValue(trx, true))
          .whereRaw('?? = ??', [
            otherSideTable.primaryKey.column_name,
            `${vTn}.${otherSideColName}`,
          ]),
      );
    }
    deleteQb.delete();
    if (execQb) {
      await execQb(deleteQb);
    } else {
      await deleteQb;
    }
    // Return only the rows that were actually deleted (not preserved for soft-deleted other side)
    if (softDeleteCol && otherSideColName) {
      const deletedRowsQb = trx(vTn)
        .select(vChildCol.column_name, vParentCol.column_name)
        .where(filterColName, filterSubquery);
      const deletedRows = execQb
        ? await execQb(deletedRowsQb)
        : await deletedRowsQb;
      const deletedSet = new Set(
        deletedRows.map(
          (r) => `${r[vChildCol.column_name]}:${r[vParentCol.column_name]}`,
        ),
      );
      return existingRows
        .filter(
          (row) =>
            !deletedSet.has(
              `${row[vChildCol.column_name]}:${row[vParentCol.column_name]}`,
            ),
        )
        .map((row) => ({
          childFk: row[vChildCol.column_name],
          parentFk: row[vParentCol.column_name],
        }));
    }

    return existingRows.map((row) => ({
      childFk: row[vChildCol.column_name],
      parentFk: row[vParentCol.column_name],
    }));
  }

  /**
   * Generate unlink audit log entries for removed junction rows.
   * Produces the same audit entries that individual removeChild calls would.
   */
  private async generateUnlinkAuditLogs(
    removedPairs: Array<{ childFk: any; parentFk: any }>,
    relationType: RelationTypes,
    parentTable: Model,
    childTable: Model,
  ) {
    if (!removedPairs.length) return;

    const { baseModel } = this.relationContext;

    // Batch-fetch display values for all evicted rows. Thread the LTAR's
    // custom display column (fk_display_value_column_id) per side via
    // getDisplayColForModel — returns the override only for the related side
    // and undefined otherwise (so the source side falls back to default PV).
    const [parentDisplayColumn, childDisplayColumn] = await Promise.all([
      this.getDisplayColForModel(parentTable),
      this.getDisplayColForModel(childTable),
    ]);
    const dvMap = await baseModel.fetchDisplayValueMap(
      removedPairs.flatMap((pair) => [
        {
          model: parentTable,
          id: pair.parentFk,
          displayColumn: parentDisplayColumn,
        },
        {
          model: childTable,
          id: pair.childFk,
          displayColumn: childDisplayColumn,
        },
      ]),
    );

    for (const pair of removedPairs) {
      const parentDisplayValue = dvMap.get(
        displayValueMapKey({
          model: parentTable,
          id: pair.parentFk,
          displayColumn: parentDisplayColumn,
        }),
      );
      const childDisplayValue = dvMap.get(
        displayValueMapKey({
          model: childTable,
          id: pair.childFk,
          displayColumn: childDisplayColumn,
        }),
      );

      this.auditUpdateObj.push({
        rowId: pair.parentFk,
        refRowId: pair.childFk,
        displayValue: parentDisplayValue,
        refDisplayValue: childDisplayValue,
        opSubType: AuditOperationSubTypes.UNLINK_RECORD,
        type: relationType,
        direction: 'parent_child',
      });

      if (parentTable.id !== childTable.id) {
        this.auditUpdateObj.push({
          rowId: pair.childFk,
          refRowId: pair.parentFk,
          displayValue: childDisplayValue,
          refDisplayValue: parentDisplayValue,
          opSubType: AuditOperationSubTypes.UNLINK_RECORD,
          type: getOppositeRelationType(relationType),
          direction: 'child_parent',
        });
      }
    }
  }

  /**
   * Enforce v2 cardinality constraints and insert the new link atomically.
   * Wraps everything in a single DB transaction (skipped for external mux sources).
   * Batch delete instead of per-row removeChild.
   * F14 fix: single broadcast after all operations.
   */
  private async enforceV2CardinalityAndInsert(params: {
    vChildCol: Column;
    vParentCol: Column;
    childOrderCol: Column | null;
    parentOrderCol: Column | null;
    vTn: string | Knex.Raw;
    column: Column;
    req: any;
    refTableLinkColumnId: string;
  }) {
    const {
      relationColOptions: colOptions,
      baseModel,
      parentBaseModel,
      parentColumn,
      parentTable,
      parentTn,
      childBaseModel,
      childColumn,
      childTable,
      childTn,
      childId,
      parentId,
      relationColumn,
    } = this.relationContext;

    const {
      vChildCol,
      vParentCol,
      childOrderCol,
      parentOrderCol,
      vTn,
      column,
      req,
      refTableLinkColumnId,
    } = params;
    const linkColIds = touchedLinkColumnIds(column.id, refTableLinkColumnId);

    const allAffectedParentIds: any[] = [];
    const allAffectedChildIds: any[] = [];
    let moRemovedPairs: Array<{ childFk: any; parentFk: any }> = [];
    let omRemovedPairs: Array<{ childFk: any; parentFk: any }> = [];

    // Helper: execute a query builder through execAndParse (routes via mux
    // for external sources) instead of direct Knex Runner execution.
    const execQb = async (qb: any, opts?: { first?: boolean }) => {
      return baseModel.execAndParse(qb, null, { raw: true, ...opts });
    };

    // Wrap cardinality enforcement + insert in a single transaction.
    // External mux sources don't support PG transactions over HTTP — skip
    // the transaction wrapper but still execute queries through execAndParse.
    const isExternal = !!baseModel.dbDriver.isExternal;
    const trx: any = isExternal
      ? baseModel.dbDriver
      : await baseModel.dbDriver.transaction();
    try {
      // ManyToOne / OneToOne: this child can only link to one parent
      // → remove all existing junction rows for this child
      if (['mo', 'oo'].includes(colOptions.type)) {
        const childFkSubquery = trx(childTn)
          .select(childColumn.column_name)
          .where(_wherePk(childTable.primaryKeys, childId))
          .first();

        moRemovedPairs = await this.batchDeleteJunctionRows(trx, {
          vTn,
          vChildCol,
          vParentCol,
          filterColName: vChildCol.column_name,
          filterSubquery: childFkSubquery,
          execQb: isExternal ? execQb : undefined,
          otherSideTable: parentTable,
          otherSideColName: vParentCol.column_name,
          otherSideTn: parentTn,
        });

        for (const pair of moRemovedPairs) {
          allAffectedParentIds.push(pair.parentFk);
        }

        if (moRemovedPairs.length > 1) {
          logger.warn(
            `V2 cardinality enforcement removed ${moRemovedPairs.length} junction rows ` +
              `(expected 0-1) for child ${childId} on column ${relationColumn.id}`,
          );
        }
      }

      // OneToMany / OneToOne: this parent can only be linked to by one child
      // → remove all existing junction rows for this parent
      if (['om', 'oo'].includes(colOptions.type)) {
        const parentFkSubquery = trx(parentTn)
          .select(parentColumn.column_name)
          .where(_wherePk(parentTable.primaryKeys, parentId))
          .first();

        omRemovedPairs = await this.batchDeleteJunctionRows(trx, {
          vTn,
          vChildCol,
          vParentCol,
          filterColName: vParentCol.column_name,
          filterSubquery: parentFkSubquery,
          otherSideTable: childTable,
          otherSideColName: vChildCol.column_name,
          otherSideTn: childTn,
          execQb: isExternal ? execQb : undefined,
        });

        for (const pair of omRemovedPairs) {
          allAffectedChildIds.push(pair.childFk);
        }

        if (omRemovedPairs.length > 1) {
          logger.warn(
            `V2 cardinality enforcement removed ${omRemovedPairs.length} junction rows ` +
              `(expected 0-1) for parent ${parentId} on column ${relationColumn.id}`,
          );
        }
      }

      // Insert the new junction row
      if (baseModel.isSnowflake || baseModel.isDatabricks) {
        const parentPK = trx(parentTn)
          .select(parentColumn.column_name)
          .where(_wherePk(parentTable.primaryKeys, parentId))
          .first();

        const childPK = trx(childTn)
          .select(childColumn.column_name)
          .where(_wherePk(childTable.primaryKeys, childId))
          .first();

        const insertQb = trx.raw(
          `INSERT INTO ?? (??, ??) SELECT (${parentPK.toQuery()}), (${childPK.toQuery()})`,
          [vTn, vParentCol.column_name, vChildCol.column_name],
        );
        if (isExternal) {
          await execQb(insertQb);
        } else {
          await insertQb;
        }
      } else {
        const orderVals = await this.computeJunctionAppendOrder({
          runner: trx,
          vTn,
          vChildCol,
          vParentCol,
          childOrderCol,
          parentOrderCol,
        });
        const insertObj = {
          [vParentCol.column_name]: trx(parentTn)
            .select(parentColumn.column_name)
            .where(_wherePk(parentTable.primaryKeys, parentId))
            .first(),
          [vChildCol.column_name]: trx(childTn)
            .select(childColumn.column_name)
            .where(_wherePk(childTable.primaryKeys, childId))
            .first(),
          ...orderVals,
        };
        const insertQb = trx(vTn).insert(insertObj);
        if (isExternal) {
          await execQb(insertQb);
        } else {
          await insertQb;
        }
      }

      if (!isExternal) await trx.commit();
    } catch (e) {
      if (!isExternal) await trx.rollback();
      throw e;
    }

    // Generate audit logs after transaction (needs display value queries)
    if (moRemovedPairs.length) {
      await this.generateUnlinkAuditLogs(
        moRemovedPairs,
        colOptions.type as RelationTypes,
        parentTable,
        childTable,
      );
    }
    if (omRemovedPairs.length) {
      await this.generateUnlinkAuditLogs(
        omRemovedPairs,
        colOptions.type as RelationTypes,
        parentTable,
        childTable,
      );
    }

    // Single batch of updateLastModified and broadcast after transaction
    // Include evicted row IDs so their updated_at is refreshed too
    const allParentRowIds = [
      parentId,
      ...allAffectedParentIds.filter((id) => id !== parentId),
    ];
    const allChildRowIds = [
      childId,
      ...allAffectedChildIds.filter((id) => id !== childId),
    ];

    await parentBaseModel.updateLastModified({
      baseModel: parentBaseModel,
      model: parentTable,
      rowIds: allParentRowIds,
      cookie: req,
      updatedColIds: [refTableLinkColumnId],
    });

    await childBaseModel.updateLastModified({
      baseModel: childBaseModel,
      model: childTable,
      rowIds: allChildRowIds,
      cookie: req,
      updatedColIds: [column.id],
    });

    await parentBaseModel.broadcastLinkUpdates(allParentRowIds, linkColIds);
    await childBaseModel.broadcastLinkUpdates(allChildRowIds, linkColIds);
  }

  async addChild(params: {
    onlyUpdateAuditLogs?: boolean;
    prevData?: Record<string, any>;
    req: any;
  }) {
    const {
      relationColOptions: colOptions,
      baseModel,
      parentBaseModel,
      parentColumn,
      parentTable,
      parentTn,
      childBaseModel,
      childColumn,
      childTable,
      childTn,

      childId,
      parentId,
      relationColumn,
    } = this.relationContext;

    const column = relationColumn;

    // Get the corresponding link column ID for the parent table
    const refTableLinkColumnId = (
      await extractCorrespondingLinkColumn(baseModel.context, {
        ltarColumn: column,
        referencedTable:
          colOptions.fk_related_model_id === parentTable.id
            ? parentTable
            : childTable,
      })
    )?.id;
    const linkColIds = touchedLinkColumnIds(column.id, refTableLinkColumnId);

    const isMMLike = isMMOrMMLike(this.relationContext.relationColumn);

    const { onlyUpdateAuditLogs, req } = params;
    if (onlyUpdateAuditLogs && colOptions.type !== RelationTypes.BELONGS_TO) {
      return await this.handleOnlyUpdateAudit(params);
    }

    // Create webhook handler before any mutations (captures pre-state)
    const webhookHandler = await RelationUpdateWebhookHandler.beginUpdate(
      {
        childBaseModel,
        parentBaseModel,
        user: req.user,
        ignoreWebhook: req.query?.ignoreWebhook,
        skipChildRow: onlyUpdateAuditLogs,
      },
      {
        parent: parentId,
        child: childId,
      },
    );

    const relationType = isMMLike
      ? RelationTypes.MANY_TO_MANY
      : colOptions.type;

    switch (relationType) {
      case RelationTypes.MANY_TO_MANY:
        {
          const {
            vChildCol,
            vParentCol,
            childOrderCol,
            parentOrderCol,
            assocBaseModel,
            vTn,
          } = await this.resolveJunctionMeta();

          // V2 constrained relations (MO, OM, OO): enforce cardinality in a transaction
          if (isMMLike && colOptions.type !== RelationTypes.MANY_TO_MANY) {
            await this.enforceV2CardinalityAndInsert({
              vChildCol,
              vParentCol,
              childOrderCol,
              parentOrderCol,
              vTn,
              column,
              req,
              refTableLinkColumnId,
            });
          } else {
            // Standard MM: just insert, no cardinality enforcement needed
            if (baseModel.isSnowflake || baseModel.isDatabricks) {
              const parentPK = parentBaseModel
                .dbDriver(parentTn)
                .select(parentColumn.column_name)
                .where(_wherePk(parentTable.primaryKeys, parentId))
                .first();

              const childPK = childBaseModel
                .dbDriver(childTn)
                .select(childColumn.column_name)
                .where(_wherePk(childTable.primaryKeys, childId))
                .first();

              await baseModel.execAndParse(
                baseModel.dbDriver.raw(
                  `INSERT INTO ?? (??, ??) SELECT (${parentPK.toQuery()}), (${childPK.toQuery()})`,
                  [vTn, vParentCol.column_name, vChildCol.column_name],
                ) as any,
                null,
                { raw: true },
              );
            } else {
              const orderVals = await this.computeJunctionAppendOrder({
                runner: baseModel.dbDriver,
                vTn,
                vChildCol,
                vParentCol,
                childOrderCol,
                parentOrderCol,
              });
              await assocBaseModel.execAndParse(
                baseModel.dbDriver(vTn).insert({
                  [vParentCol.column_name]: baseModel
                    .dbDriver(parentTn)
                    .select(parentColumn.column_name)
                    .where(_wherePk(parentTable.primaryKeys, parentId))
                    .first(),
                  [vChildCol.column_name]: baseModel
                    .dbDriver(childTn)
                    .select(childColumn.column_name)
                    .where(_wherePk(childTable.primaryKeys, childId))
                    .first(),
                  ...orderVals,
                }),
                null,
                { raw: true },
              );
            }

            await parentBaseModel.updateLastModified({
              baseModel: parentBaseModel,
              model: parentTable,
              rowIds: [parentId],
              cookie: req,
              updatedColIds: [refTableLinkColumnId],
            });

            await parentBaseModel.broadcastLinkUpdates([parentId], linkColIds);

            await childBaseModel.updateLastModified({
              baseModel: childBaseModel,
              model: childTable,
              rowIds: [childId],
              cookie: req,
              updatedColIds: [column.id],
            });

            await childBaseModel.broadcastLinkUpdates([childId], linkColIds);
          }
        }
        break;
      case RelationTypes.HAS_MANY:
        {
          const linkedHmRowObj = await this.getHmOrOoChildRow();

          const oldRowId = linkedHmRowObj
            ? linkedHmRowObj?.[childColumn?.column_name]
            : null;

          if (oldRowId) {
            await webhookHandler.addAffectedParentId(oldRowId);
            const [childDisplayColumn, parentDisplayColumn] = await Promise.all(
              [
                this.getDisplayColForModel(childTable),
                this.getDisplayColForModel(parentTable),
              ],
            );
            const [parentRelatedPkValue, childRelatedPkValue] =
              await baseModel.readOnlyPrimariesByPkFromModel([
                {
                  model: childTable,
                  id: childId,
                  displayColumn: childDisplayColumn,
                },
                {
                  model: parentTable,
                  id: oldRowId,
                  displayColumn: parentDisplayColumn,
                },
              ]);

            this.auditUpdateObj.push({
              rowId: oldRowId as string,
              refRowId: childId,
              opSubType: AuditOperationSubTypes.UNLINK_RECORD,
              refDisplayValue: parentRelatedPkValue,
              displayValue: childRelatedPkValue,
              direction: 'parent_child',
              type: colOptions.type as RelationTypes,
            });

            this.auditUpdateObj.push({
              rowId: childId,
              refRowId: oldRowId as string,
              opSubType: AuditOperationSubTypes.UNLINK_RECORD,
              displayValue: parentRelatedPkValue,
              refDisplayValue: childRelatedPkValue,
              direction: 'child_parent',
              type: getOppositeRelationType(colOptions.type),
            });
            await parentBaseModel.updateLastModified({
              baseModel: parentBaseModel,
              model: parentTable,
              rowIds: [oldRowId],
              cookie: req,
              updatedColIds: [column.id],
            });
            // Its search cells still show the row it no longer links to.
            await parentBaseModel.trackSearchIndexIds([oldRowId]);
          }

          await childBaseModel.execAndParse(
            baseModel
              .dbDriver(childTn)
              .update({
                [childColumn.column_name]: baseModel.dbDriver.from(
                  baseModel
                    .dbDriver(parentTn)
                    .select(parentColumn.column_name)
                    .where(_wherePk(parentTable.primaryKeys, parentId))
                    .first()
                    .as('___cn_alias'),
                ),
              })
              .where(_wherePk(childTable.primaryKeys, childId)),
            null,
            { raw: true },
          );
          // await triggerAfterRemoveChild();

          await childBaseModel.updateLastModified({
            baseModel: childBaseModel,
            model: childTable,
            rowIds: [childId],
            cookie: req,
            updatedColIds: [refTableLinkColumnId],
          });

          await childBaseModel.broadcastLinkUpdates([childId], linkColIds);

          await parentBaseModel.updateLastModified({
            baseModel: parentBaseModel,
            model: parentTable,
            rowIds: [parentId],
            cookie: req,
            updatedColIds: [column.id],
          });

          await parentBaseModel.broadcastLinkUpdates([parentId], linkColIds);
        }
        break;
      case RelationTypes.BELONGS_TO:
        {
          // An FK-only update has already written the new FK; its old one is in prevData.
          const oldParentRowId =
            onlyUpdateAuditLogs && params.prevData
              ? params.prevData[childColumn.title] ?? null
              : (await this.getHmOrOoChildRow())?.[childColumn.column_name] ??
                null;
          if (oldParentRowId) {
            await webhookHandler.addAffectedParentId(oldParentRowId);
            const [parentDisplayColumn, childDisplayColumn] = await Promise.all(
              [
                this.getDisplayColForModel(parentTable),
                this.getDisplayColForModel(childTable),
              ],
            );
            const [parentRelatedPkValue, childRelatedPkValue] =
              await baseModel.readOnlyPrimariesByPkFromModel([
                {
                  model: parentTable,
                  id: oldParentRowId,
                  displayColumn: parentDisplayColumn,
                },
                {
                  model: childTable,
                  id: childId,
                  displayColumn: childDisplayColumn,
                },
              ]);

            this.auditUpdateObj.push({
              rowId: oldParentRowId as string,
              refRowId: childId,
              opSubType: AuditOperationSubTypes.UNLINK_RECORD,
              displayValue: parentRelatedPkValue,
              refDisplayValue: childRelatedPkValue,
              direction: 'parent_child',
              type: colOptions.type as RelationTypes,
            });

            this.auditUpdateObj.push({
              rowId: childId,
              refRowId: oldParentRowId as string,
              opSubType: AuditOperationSubTypes.UNLINK_RECORD,
              displayValue: childRelatedPkValue,
              refDisplayValue: parentRelatedPkValue,
              direction: 'child_parent',
              type: getOppositeRelationType(colOptions.type),
            });

            await parentBaseModel.updateLastModified({
              baseModel: parentBaseModel,
              model: parentTable,
              rowIds: [oldParentRowId],
              cookie: req,
              updatedColIds: [
                (
                  await extractCorrespondingLinkColumn(childBaseModel.context, {
                    ltarColumn: column,
                    referencedTable: parentTable,
                  })
                )?.id,
              ],
            });
            // Its search cells still show the row it no longer links to.
            await parentBaseModel.trackSearchIndexIds([oldParentRowId]);
          }

          await childBaseModel.execAndParse(
            childBaseModel
              .dbDriver(childTn)
              .update({
                [childColumn.column_name]: baseModel.dbDriver.from(
                  baseModel
                    .dbDriver(parentTn)
                    .select(parentColumn.column_name)
                    .where(_wherePk(parentTable.primaryKeys, parentId))
                    .first()
                    .as('___cn_alias'),
                ),
              })
              .where(_wherePk(childTable.primaryKeys, childId)),
            null,
            { raw: true },
          );

          // await triggerAfterRemoveChild();
          await childBaseModel.updateLastModified({
            baseModel: childBaseModel,
            model: childTable,
            rowIds: [childId],
            cookie: req,
            updatedColIds: [column.id],
          });

          await childBaseModel.broadcastLinkUpdates([childId], linkColIds);

          await parentBaseModel.updateLastModified({
            baseModel: parentBaseModel,
            model: parentTable,
            rowIds: [parentId],
            cookie: req,
            updatedColIds: [refTableLinkColumnId],
          });

          await parentBaseModel.broadcastLinkUpdates([parentId], linkColIds);
        }
        break;
      case RelationTypes.ONE_TO_ONE:
        {
          // 1. check current row is linked with another child
          const linkedCurrentOoRowObj =
            await this.getHmOrOoChildLinkedWithParent();

          if (linkedCurrentOoRowObj) {
            const oldChildRowId = getCompositePkValue(
              childTable.primaryKeys,
              baseModel.extractPksValues(linkedCurrentOoRowObj),
            );

            if (oldChildRowId) {
              await webhookHandler.addAffectedChildId(oldChildRowId);
              const [childDisplayColumn, parentDisplayColumn] =
                await Promise.all([
                  this.getDisplayColForModel(childTable),
                  this.getDisplayColForModel(parentTable),
                ]);
              const [parentRelatedPkValue, childRelatedPkValue] =
                await baseModel.readOnlyPrimariesByPkFromModel([
                  {
                    model: childTable,
                    id: oldChildRowId,
                    displayColumn: childDisplayColumn,
                  },
                  {
                    model: parentTable,
                    id: parentId,
                    displayColumn: parentDisplayColumn,
                  },
                ]);

              this.auditUpdateObj.push({
                rowId: parentId,
                refRowId: oldChildRowId as string,
                opSubType: AuditOperationSubTypes.UNLINK_RECORD,
                displayValue: parentRelatedPkValue,
                refDisplayValue: childRelatedPkValue,
                direction: 'parent_child',
                type: colOptions.type as RelationTypes,
              });

              this.auditUpdateObj.push({
                rowId: oldChildRowId as string,
                refRowId: parentId,
                opSubType: AuditOperationSubTypes.UNLINK_RECORD,
                displayValue: childRelatedPkValue,
                refDisplayValue: parentRelatedPkValue,
                direction: 'child_parent',
                type: getOppositeRelationType(colOptions.type),
              });
              await childBaseModel.updateLastModified({
                baseModel: childBaseModel,
                model: childTable,
                rowIds: [oldChildRowId],
                cookie: req,
                updatedColIds: [column.id],
              });
              // Its search cells still show the row it no longer links to.
              await childBaseModel.trackSearchIndexIds([oldChildRowId]);
            }
          }

          // 2. check current child is linked with another row cell
          const linkedOoRowObj = await this.getHmOrOoChildRow();

          const oldRowId = linkedOoRowObj
            ? linkedOoRowObj[childColumn.column_name]
            : null;
          if (oldRowId) {
            await webhookHandler.addAffectedParentId(oldRowId);
            const [childDisplayColumn, parentDisplayColumn] = await Promise.all(
              [
                this.getDisplayColForModel(childTable),
                this.getDisplayColForModel(parentTable),
              ],
            );
            const [parentRelatedPkValue, childRelatedPkValue] =
              await baseModel.readOnlyPrimariesByPkFromModel([
                {
                  model: childTable,
                  id: childId,
                  displayColumn: childDisplayColumn,
                },
                {
                  model: parentTable,
                  id: oldRowId,
                  displayColumn: parentDisplayColumn,
                },
              ]);

            this.auditUpdateObj.push({
              rowId: oldRowId as string,
              refRowId: childId,
              opSubType: AuditOperationSubTypes.UNLINK_RECORD,
              displayValue: parentRelatedPkValue,
              refDisplayValue: childRelatedPkValue,
              direction: 'parent_child',
              type: colOptions.type as RelationTypes,
            });

            this.auditUpdateObj.push({
              rowId: childId,
              refRowId: oldRowId as string,
              opSubType: AuditOperationSubTypes.UNLINK_RECORD,
              displayValue: childRelatedPkValue,
              refDisplayValue: parentRelatedPkValue,
              direction: 'child_parent',
              type: getOppositeRelationType(colOptions.type),
            });
            await parentBaseModel.updateLastModified({
              baseModel: parentBaseModel,
              model: parentTable,
              rowIds: [oldRowId],
              cookie: req,
              updatedColIds: [refTableLinkColumnId],
            });
            // Its search cells still show the row it no longer links to.
            await parentBaseModel.trackSearchIndexIds([oldRowId]);
          }
          // Unlink existing child records — but preserve FK on soft-deleted
          // rows so restore conflict detection can detect the OO violation.
          {
            const unlinkQb = baseModel
              .dbDriver(childTn)
              .where({
                [childColumn.column_name]: baseModel.dbDriver.from(
                  baseModel
                    .dbDriver(parentTn)
                    .select(parentColumn.column_name)
                    .where(_wherePk(parentTable.primaryKeys, parentId))
                    .first()
                    .as('___cn_alias'),
                ),
              })
              .update({ [childColumn.column_name]: null });

            const softDeleteCol = childTable.columns?.find((c) =>
              isDeletedCol(c),
            );
            if (softDeleteCol) {
              const notDeletedValue = deletedColValue(baseModel, false);
              unlinkQb.where(function () {
                this.whereNull(softDeleteCol.column_name).orWhere(
                  softDeleteCol.column_name,
                  notDeletedValue,
                );
              });
            }

            await childBaseModel.execAndParse(unlinkQb, null, { raw: true });
          }

          await childBaseModel.execAndParse(
            baseModel
              .dbDriver(childTn)
              .update({
                [childColumn.column_name]: baseModel.dbDriver.from(
                  baseModel
                    .dbDriver(parentTn)
                    .select(parentColumn.column_name)
                    .where(_wherePk(parentTable.primaryKeys, parentId))
                    .first()
                    .as('___cn_alias'),
                ),
              })
              .where(_wherePk(childTable.primaryKeys, childId)),
            null,
            { raw: true },
          );

          await childBaseModel.updateLastModified({
            baseModel: childBaseModel,
            model: childTable,
            rowIds: [childId],
            cookie: req,
            updatedColIds: [column.meta?.bt ? column.id : refTableLinkColumnId],
          });

          await childBaseModel.broadcastLinkUpdates([childId], linkColIds);

          await parentBaseModel.updateLastModified({
            baseModel: parentBaseModel,
            model: parentTable,
            rowIds: parentId,
            cookie: req,
            updatedColIds: [column.meta?.bt ? refTableLinkColumnId : column.id],
          });

          await parentBaseModel.broadcastLinkUpdates([parentId], linkColIds);
        }
        break;
    }

    this.auditUpdateObj.push({
      rowId: parentId,
      refRowId: childId,
      opSubType: AuditOperationSubTypes.LINK_RECORD,
      type: colOptions.type as RelationTypes,
      direction: 'parent_child',
    });

    this.auditUpdateObj.push({
      rowId: childId,
      refRowId: parentId,
      opSubType: AuditOperationSubTypes.LINK_RECORD,
      type: getOppositeRelationType(colOptions.type),
      direction: 'child_parent',
    });

    await webhookHandler.finishUpdate();
  }

  async removeChild(params: { req: any }) {
    const {
      relationColumn,
      relationColOptions: colOptions,
      baseModel,
      parentBaseModel,
      parentColumn,
      parentTable,
      parentTn,
      childBaseModel,
      childColumn,
      childTable,
      childTn,

      childId,
      parentId,
      mmContext,
    } = this.relationContext;
    const column = relationColumn;

    const { req } = params;

    // Resolve once — every branch uses the same column + table
    const refTableLinkColumnId = (
      await extractCorrespondingLinkColumn(childBaseModel.context, {
        ltarColumn: relationColumn,
        referencedTable: parentTable,
      })
    )?.id;
    const linkColIds = touchedLinkColumnIds(column.id, refTableLinkColumnId);

    const webhookHandler = await RelationUpdateWebhookHandler.beginUpdate(
      {
        childBaseModel,
        parentBaseModel,
        user: req.user,
        ignoreWebhook: req.query?.ignoreWebhook,
      },
      {
        parent: parentId,
        child: childId,
      },
    );

    const relationType = isMMOrMMLike(relationColumn)
      ? RelationTypes.MANY_TO_MANY
      : colOptions.type;

    switch (relationType) {
      case RelationTypes.MANY_TO_MANY:
        {
          const vChildCol = await colOptions.getMMChildColumn();
          const vParentCol = await colOptions.getMMParentColumn();
          const vTable = await colOptions.getMMModel();
          const assocBaseModel = await Model.getBaseModelSQL(mmContext, {
            model: vTable,
            dbDriver: baseModel.dbDriver,
          });
          const vTn = assocBaseModel.getTnPath(vTable);

          await assocBaseModel.execAndParse(
            baseModel
              .dbDriver(vTn)
              .where({
                [vParentCol.column_name]: baseModel
                  .dbDriver(parentTn)
                  .select(parentColumn.column_name)
                  .where(_wherePk(parentTable.primaryKeys, parentId))
                  .first(),
                [vChildCol.column_name]: baseModel
                  .dbDriver(childTn)
                  .select(childColumn.column_name)
                  .where(_wherePk(childTable.primaryKeys, childId))
                  .first(),
              })
              .delete(),
            null,
            { raw: true },
          );

          await parentBaseModel.updateLastModified({
            baseModel: parentBaseModel,
            model: parentTable,
            rowIds: [parentId],
            cookie: req,
            updatedColIds: [refTableLinkColumnId],
          });

          await parentBaseModel.broadcastLinkUpdates([parentId], linkColIds);

          await childBaseModel.updateLastModified({
            baseModel: childBaseModel,
            model: childTable,
            rowIds: [childId],
            cookie: req,
            updatedColIds: [colOptions.fk_column_id],
          });

          await childBaseModel.broadcastLinkUpdates([childId], linkColIds);
        }
        break;
      case RelationTypes.HAS_MANY:
        {
          await childBaseModel.execAndParse(
            baseModel
              .dbDriver(childTn)
              // .where({
              //   [childColumn.cn]: this.dbDriver(parentTable.tn)
              //     .select(parentColumn.cn)
              //     .where(parentTable.primaryKey.cn, rowId)
              //     .first()
              // })
              .where(_wherePk(childTable.primaryKeys, childId))
              .update({ [childColumn.column_name]: null }),
            null,
            { raw: true },
          );
          await childBaseModel.updateLastModified({
            baseModel: childBaseModel,
            model: childTable,
            rowIds: [childId],
            cookie: req,
            updatedColIds: [colOptions.fk_column_id],
          });

          await childBaseModel.broadcastLinkUpdates([childId], linkColIds);

          await parentBaseModel.updateLastModified({
            baseModel: parentBaseModel,
            model: parentTable,
            rowIds: [parentId],
            cookie: req,
            updatedColIds: [refTableLinkColumnId],
          });

          await parentBaseModel.broadcastLinkUpdates([parentId], linkColIds);
        }
        break;
      case RelationTypes.BELONGS_TO:
        {
          await childBaseModel.execAndParse(
            baseModel
              .dbDriver(childTn)
              // .where({
              //   [childColumn.cn]: this.dbDriver(parentTable.tn)
              //     .select(parentColumn.cn)
              //     .where(parentTable.primaryKey.cn, childId)
              //     .first()
              // })
              .where(_wherePk(childTable.primaryKeys, childId))
              .update({ [childColumn.column_name]: null }),
            null,
            { raw: true },
          );

          await childBaseModel.updateLastModified({
            baseModel: childBaseModel,
            model: childTable,
            rowIds: [childId],
            cookie: req,
            updatedColIds: [column.id],
          });

          await childBaseModel.broadcastLinkUpdates([childId], linkColIds);

          await parentBaseModel.updateLastModified({
            baseModel: parentBaseModel,
            model: parentTable,
            rowIds: [parentId],
            cookie: req,
            updatedColIds: [refTableLinkColumnId],
          });

          await parentBaseModel.broadcastLinkUpdates([parentId], linkColIds);
        }
        break;
      case RelationTypes.ONE_TO_ONE:
        {
          await childBaseModel.execAndParse(
            baseModel
              .dbDriver(childTn)
              .where(_wherePk(childTable.primaryKeys, childId))
              .update({ [childColumn.column_name]: null }),
            null,
            { raw: true },
          );

          await childBaseModel.updateLastModified({
            baseModel: childBaseModel,
            model: childTable,
            rowIds: [childId],
            cookie: req,
            updatedColIds: [colOptions.fk_column_id],
          });

          await childBaseModel.broadcastLinkUpdates([childId], linkColIds);

          await parentBaseModel.updateLastModified({
            baseModel: parentBaseModel,
            model: parentTable,
            rowIds: [parentId],
            cookie: req,
            updatedColIds: [refTableLinkColumnId],
          });
          await parentBaseModel.broadcastLinkUpdates([parentId], linkColIds);
        }
        break;
    }

    this.auditUpdateObj.push({
      rowId: parentId,
      refRowId: childId,
      opSubType: AuditOperationSubTypes.UNLINK_RECORD,
      type: colOptions.type as RelationTypes,
      direction: 'parent_child',
    });
    if (parentTable.id !== childTable.id) {
      this.auditUpdateObj.push({
        rowId: childId,
        refRowId: parentId,
        opSubType: AuditOperationSubTypes.UNLINK_RECORD,
        type: getOppositeRelationType(colOptions.type),
        direction: 'child_parent',
      });
    }

    await webhookHandler.finishUpdate();
  }

  async handleOnlyUpdateAudit(params: {
    onlyUpdateAuditLogs?: boolean;
    prevData?: Record<string, any>;
    req: any;
  }) {
    const {
      relationColumn: column,
      relationColOptions: colOptions,
      baseModel,
      parentTable,
      childTable,

      childId,
      parentId,
    } = this.relationContext;
    const { prevData } = params;

    const oldChildRowId = prevData[column.title]
      ? getCompositePkValue(
          parentTable.primaryKeys,
          baseModel.extractPksValues(prevData[column.title]),
        )
      : null;

    // Re-fetch the old parent's display value via readOnlyPrimariesByPkFromModel
    // rather than reading from prevData[column.title] — the upstream readByPk
    // that produced prevData doesn't thread fk_display_value_column_id, so the
    // nested LTAR object only has pk+pv and never carries the override column.
    const [childDisplayColumn, parentDisplayColumn] = await Promise.all([
      this.getDisplayColForModel(childTable),
      oldChildRowId
        ? this.getDisplayColForModel(parentTable)
        : Promise.resolve(undefined),
    ]);
    const dvProps = [
      {
        model: childTable,
        id: childId,
        displayColumn: childDisplayColumn,
      },
      ...(oldChildRowId
        ? [
            {
              model: parentTable,
              id: oldChildRowId,
              displayColumn: parentDisplayColumn,
            },
          ]
        : []),
    ];
    const [childRelatedPkValue, oldParentDisplayValue = null] =
      await baseModel.readOnlyPrimariesByPkFromModel(dvProps);

    if (oldChildRowId) {
      this.auditUpdateObj.push({
        rowId: parentId,
        refRowId: oldChildRowId as string,
        opSubType: AuditOperationSubTypes.UNLINK_RECORD,
        displayValue: oldParentDisplayValue,
        refDisplayValue: childRelatedPkValue,
        direction: 'parent_child',
        type: colOptions.type as RelationTypes,
      });

      this.auditUpdateObj.push({
        rowId: oldChildRowId as string,
        refRowId: parentId,
        opSubType: AuditOperationSubTypes.UNLINK_RECORD,
        displayValue: childRelatedPkValue,
        refDisplayValue: oldParentDisplayValue,
        direction: 'child_parent',
        type: getOppositeRelationType(colOptions.type),
      });
    }
  }

  /** Audits for a belongs-to FK an update already wrote: unlink from the old parent, link to the new one. */
  collectFkChangeAudits({
    oldParentId,
    newParentId,
  }: {
    oldParentId: string | null;
    newParentId: string | null;
  }) {
    const { relationColOptions: colOptions, childId } = this.relationContext;

    for (const [parentId, opSubType] of [
      [oldParentId, AuditOperationSubTypes.UNLINK_RECORD],
      [newParentId, AuditOperationSubTypes.LINK_RECORD],
    ] as const) {
      if (parentId === null || parentId === undefined) continue;

      this.auditUpdateObj.push({
        rowId: parentId,
        refRowId: childId,
        opSubType,
        type: colOptions.type as RelationTypes,
        direction: 'parent_child',
      });
      this.auditUpdateObj.push({
        rowId: childId,
        refRowId: parentId,
        opSubType,
        type: getOppositeRelationType(colOptions.type),
        direction: 'child_parent',
      });
    }
  }

  async getAuditUpdateObj(req: any) {
    const { childTable, parentTable, relationColumn, baseModel } =
      this.relationContext;

    // Find the paired link column on the related table
    const pairedCol = await extractCorrespondingLinkColumn(baseModel.context, {
      ltarColumn: relationColumn,
      referencedTableColumns:
        relationColumn.fk_model_id === parentTable.id
          ? childTable.columns
          : parentTable.columns,
    });

    // Determine which link column belongs to which table
    const isRelColOnParent = relationColumn.fk_model_id === parentTable.id;
    const parentLinkCol = isRelColOnParent
      ? relationColumn
      : pairedCol || relationColumn;
    const childLinkCol = isRelColOnParent
      ? pairedCol || relationColumn
      : relationColumn;

    return this.auditUpdateObj.map((log) => {
      const column =
        log.direction === 'parent_child' ? parentLinkCol : childLinkCol;
      const refColumn =
        log.direction === 'parent_child' ? childLinkCol : parentLinkCol;
      return {
        ...log,
        model: log.direction === 'parent_child' ? parentTable : childTable,
        refModel: log.direction === 'parent_child' ? childTable : parentTable,
        columnTitle: column.title,
        refColumnTitle: refColumn.title,
        columnId: column.id,
        req,
      } as AuditUpdateObj;
    });
  }
}
