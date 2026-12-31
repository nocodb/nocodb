import { Logger } from '@nestjs/common';
import {
  AuditV1OperationTypes,
  extractFilterFromXwhere,
  isDeletedCol,
  isLinksOrLTAR,
  isMMOrMMLike,
  isSmartText,
  UITypes,
} from 'nocodb-sdk';
import type { Knex } from 'knex';
import type { NcRequest } from 'nocodb-sdk';
import type CustomKnex from '~/db/CustomKnex';
import type {
  IBaseModelSqlV2,
  PermanentDeleteOptions,
} from '~/db/IBaseModelSqlV2';
import type { LinkToAnotherRecordColumn } from '~/models';
import {
  _wherePk,
  deletedColValue,
  getCompositePkValue,
  linkedRecordColumnIds,
  shouldCascadeLinkCleanup,
} from '~/helpers/dbHelpers';
import { NcError } from '~/helpers/catchError';
import conditionV2 from '~/db/conditionV2';
import { runWithQueryGuard } from '~/db/queryGuard';
import { getSearchFilters, hasSearchTerm } from '~/db/search';
import { Column, FileReference, Filter, Model } from '~/models';

export type ExecQueryType = (param: {
  trx: Knex.Transaction | CustomKnex;
  qb: any;
  ids: any[];
  rows: any[];
}) => any[];

export interface BulkAllChunk {
  ids: any[];
  rows: any[];
  /** The records as they were before the delete */
  records: any[];
  notifications: {
    baseModel: any;
    model: any;
    ids: string[];
    colId: string;
  }[];
}

export interface BulkAllResult {
  committed: BulkAllChunk[];
  error?: unknown;
}

export type MetaQueryType = (param: {
  qb: any;
  ids: any[];
  rows: any[];
}) => void | any;

// use class to support override
export class BaseModelDelete {
  constructor(protected readonly baseModel: IBaseModelSqlV2) {}
  logger = new Logger(BaseModelDelete.name);

  get isDbExternal() {
    return false;
  }

  async prepareBulkDeleteAll({
    args = {},
    cookie,
  }: {
    cookie: NcRequest;
    skip_hooks?: boolean;
    args: {
      where?: string;
      filterArr?: Filter[];
      viewId?: string;
      skipPks?: string;
      search?: string;
      searchTz?: string;
      permanentDelete?: boolean;
    };
  }) {
    const columns = await this.baseModel.model.getColumns();
    const { where } = this.baseModel._getListArgs(args);
    const qb = this.baseModel.dbDriver(this.baseModel.tnPath);
    const aliasColObjMap = await this.baseModel.model.getAliasColObjMap(
      columns,
    );

    // If skipPks provided then add it in qb
    if (args.skipPks) {
      qb.where((innerQb) => {
        args.skipPks.split(',').forEach((pk) => {
          innerQb.andWhereNot(_wherePk(this.baseModel.model.primaryKeys, pk));
        });
        return innerQb;
      });
    }

    const { filters: filterObj } = extractFilterFromXwhere(
      this.baseModel.context,
      where,
      aliasColObjMap,
      true,
    );

    // Resolve RLS conditions for bulkDeleteAll
    const rlsConditionsBDA = await this.baseModel.getRlsConditions();
    const rlsFilterGroupBDA = rlsConditionsBDA.length
      ? [new Filter({ children: rlsConditionsBDA, is_group: true })]
      : [];

    await conditionV2(
      this.baseModel,
      [
        ...rlsFilterGroupBDA,
        new Filter({
          children: args.filterArr || [],
          is_group: true,
          logical_op: 'and',
        }),
        new Filter({
          children: filterObj,
          is_group: true,
          logical_op: 'and',
        }),
        ...(args.viewId
          ? [
              new Filter({
                children:
                  (await Filter.rootFilterList(this.baseModel.context, {
                    viewId: args.viewId,
                  })) || [],
                is_group: true,
              }),
            ]
          : []),
      ],
      qb,
      undefined,
      true,
    );

    if (hasSearchTerm(args)) {
      // `search` is ignored outside a search guard, which only read requests run
      // under. Set it here, and refuse a term that adds no filter: dropping it
      // would widen the delete to every row in the view.
      const searchFilters = await runWithQueryGuard({ search: true }, () =>
        getSearchFilters(this.baseModel, args),
      );
      if (!searchFilters.length) {
        NcError.get(this.baseModel.context).badRequest(
          'The search could not be applied to this delete',
        );
      }
      await conditionV2(this.baseModel, searchFilters, qb, undefined, true);
    }

    const execQueries: ExecQueryType[] = [];

    const metaQueries: MetaQueryType[] = [];
    const source = await this.baseModel.getSource();
    const isMeta = source.isMeta();

    const deletedColumn = columns.find((c) => isDeletedCol(c));
    const isSoftDelete =
      !args.permanentDelete &&
      !!deletedColumn &&
      isMeta &&
      (await this.baseModel.model.isTrashEnabledForWorkspace());

    if (isSoftDelete) {
      const notDeletedValue = deletedColValue(this.baseModel, false);
      qb.where(function () {
        this.whereNull(deletedColumn.column_name).orWhere(
          deletedColumn.column_name,
          notDeletedValue,
        );
      });
    }

    // Collect linked record info for LMT updates + realtime broadcasts
    const linkedRecordUpdates: {
      baseModel: any;
      model: any;
      column: any;
      getLinkedIds: (ids: any[]) => Promise<string[]>;
    }[] = [];

    for (const column of this.baseModel.model.columns) {
      // composite pk: cannot cascade via simple whereIn — skip all link handling
      if (this.baseModel.model.primaryKeys.length > 1) break;
      if (!isLinksOrLTAR(column)) continue;

      const colOptions =
        await column.getColOptions<LinkToAnotherRecordColumn>();

      if (!colOptions) {
        this.logger.warn(
          `prepareBulkDeleteAll: skipping link cleanup for column ${column.id} — missing relation options (orphaned link)`,
        );
        continue;
      }

      const { mmContext, parentContext, childContext } =
        await colOptions.getParentChildContext();

      // V1 BT: no FK cleanup (FK is on the deleted record itself),
      // but still collect parent IDs for LMT update
      if (colOptions.type === 'bt' && !isMMOrMMLike(column)) {
        const btChildColumn = await colOptions.getChildColumn();
        const btParentColumn = await colOptions.getParentColumn();
        if (!btChildColumn || !btParentColumn) {
          this.logger.warn(
            `prepareBulkDeleteAll: skipping bt link for column ${column.id} — related FK column missing (orphaned link)`,
          );
          continue;
        }
        const btParentTable = await btParentColumn.getModel();
        if (!btParentTable) {
          this.logger.warn(
            `prepareBulkDeleteAll: skipping bt link for column ${column.id} — related table missing (orphaned link)`,
          );
          continue;
        }
        await btParentTable.getColumns();
        const btParentBaseModel = await Model.getBaseModelSQL(parentContext, {
          model: btParentTable,
          dbDriver: this.baseModel.dbDriver,
        });

        linkedRecordUpdates.push({
          baseModel: btParentBaseModel,
          model: btParentTable,
          column,
          getLinkedIds: async (ids) => {
            const rows = await this.baseModel.execAndParse(
              this.baseModel
                .dbDriver(this.baseModel.tnPath)
                .select(btChildColumn.column_name)
                .whereIn(this.baseModel.model.primaryKey.column_name, ids)
                .whereNotNull(btChildColumn.column_name),
              null,
              { raw: true },
            );
            return [
              ...new Set(rows.map((r) => r[btChildColumn.column_name])),
            ] as string[];
          },
        });
        continue;
      }

      const relationType = isMMOrMMLike(column) ? 'mm' : colOptions.type;

      const shouldCascadeHere = await shouldCascadeLinkCleanup(
        this.baseModel.context,
        { isMeta: !!isMeta, relationType, colOptions, mmContext },
      );

      if (!shouldCascadeHere) continue;

      const childColumn = await colOptions.getChildColumn();
      const parentColumn = await colOptions.getParentColumn();
      if (!childColumn || !parentColumn) {
        this.logger.warn(
          `prepareBulkDeleteAll: skipping link cleanup for column ${column.id} — related FK column missing (orphaned link)`,
        );
        continue;
      }
      const parentTable = await parentColumn.getModel();
      const childTable = await childColumn.getModel();
      if (!childTable || !parentTable) {
        this.logger.warn(
          `prepareBulkDeleteAll: skipping link cleanup for column ${column.id} — related table missing (orphaned link)`,
        );
        continue;
      }
      await childTable.getColumns();
      await parentTable.getColumns();

      const childBaseModel = await Model.getBaseModelSQL(childContext, {
        model: childTable,
        dbDriver: this.baseModel.dbDriver,
      });

      const childTn = childBaseModel.getTnPath(childTable);

      switch (relationType) {
        case 'mm':
          {
            const vChildCol = await colOptions.getMMChildColumn();
            const vParentCol = await colOptions.getMMParentColumn();
            const vTable = await colOptions.getMMModel();
            if (!vChildCol || !vParentCol || !vTable) {
              this.logger.warn(
                `prepareBulkDeleteAll: skipping mm cleanup for column ${column.id} — junction table missing (orphaned link)`,
              );
              break;
            }
            const assocBaseModel = await Model.getBaseModelSQL(mmContext, {
              model: vTable,
              dbDriver: this.baseModel.dbDriver,
            });
            const vTn = assocBaseModel.getTnPath(vTable);

            if (!isSoftDelete) {
              execQueries.push(({ trx, ids }) => [
                trx(vTn).whereIn(vChildCol.column_name, ids).delete(),
              ]);
            }

            // Collect linked parent IDs for LMT update via junction table
            const parentBaseModel = await Model.getBaseModelSQL(parentContext, {
              model: parentTable,
              dbDriver: this.baseModel.dbDriver,
            });
            linkedRecordUpdates.push({
              baseModel: parentBaseModel,
              model: parentTable,
              column,
              getLinkedIds: async (ids) => {
                const rows = await this.baseModel.execAndParse(
                  this.baseModel
                    .dbDriver(vTn)
                    .select(vParentCol.column_name)
                    .whereIn(vChildCol.column_name, ids),
                  null,
                  { raw: true },
                );
                return rows.map((r) => r[vParentCol.column_name]);
              },
            });
          }
          break;
        case 'hm':
          {
            // skip if it's an mm table column
            const relatedTable = await colOptions.getRelatedTable();
            if (!relatedTable || relatedTable.mm) {
              break;
            }

            const childCol = await Column.get(childContext, {
              colId: colOptions.fk_child_column_id,
            });
            if (!childCol) break;

            if (!isSoftDelete) {
              execQueries.push(({ trx, ids }) => {
                const query = trx(childTn)
                  .whereIn(childCol.column_name, ids)
                  .update({
                    [childCol.column_name]: null,
                  });
                return [query];
              });
            }

            // Collect linked child IDs for LMT update
            linkedRecordUpdates.push({
              baseModel: childBaseModel,
              model: childTable,
              column,
              getLinkedIds: async (ids) => {
                const rows = await this.baseModel.execAndParse(
                  this.baseModel
                    .dbDriver(childTn)
                    .select(childTable.primaryKey.column_name)
                    .whereIn(childCol.column_name, ids),
                  null,
                  { raw: true },
                );
                return rows.map((r) => r[childTable.primaryKey.column_name]);
              },
            });
          }
          break;
        case 'oo':
          {
            if (column.meta?.bt) {
              // BT-side: FK on the deleted record — no cleanup, but collect parent IDs for LMT
              const ooParentColumn = await colOptions.getParentColumn();
              if (!ooParentColumn) break;
              const ooParentTable = await ooParentColumn.getModel();
              if (!ooParentTable) break;
              await ooParentTable.getColumns();
              const ooParentBaseModel = await Model.getBaseModelSQL(
                parentContext,
                {
                  model: ooParentTable,
                  dbDriver: this.baseModel.dbDriver,
                },
              );

              linkedRecordUpdates.push({
                baseModel: ooParentBaseModel,
                model: ooParentTable,
                column,
                getLinkedIds: async (ids) => {
                  const ooChildCol = await colOptions.getChildColumn();
                  const rows = await this.baseModel.execAndParse(
                    this.baseModel
                      .dbDriver(this.baseModel.tnPath)
                      .select(ooChildCol.column_name)
                      .whereIn(this.baseModel.model.primaryKey.column_name, ids)
                      .whereNotNull(ooChildCol.column_name),
                    null,
                    { raw: true },
                  );
                  return [
                    ...new Set(rows.map((r) => r[ooChildCol.column_name])),
                  ] as string[];
                },
              });
              break;
            }
            // HM-side: same cleanup + LMT as HM
            const ooRelatedTable = await colOptions.getRelatedTable();
            if (!ooRelatedTable || ooRelatedTable.mm) {
              break;
            }

            const ooChildCol = await Column.get(childContext, {
              colId: colOptions.fk_child_column_id,
            });
            if (!ooChildCol) break;

            if (!isSoftDelete) {
              execQueries.push(({ trx, ids }) => {
                const query = trx(childTn)
                  .whereIn(ooChildCol.column_name, ids)
                  .update({ [ooChildCol.column_name]: null });
                return [query];
              });
            }

            linkedRecordUpdates.push({
              baseModel: childBaseModel,
              model: childTable,
              column,
              getLinkedIds: async (ids) => {
                const rows = await this.baseModel.execAndParse(
                  this.baseModel
                    .dbDriver(childTn)
                    .select(childTable.primaryKey.column_name)
                    .whereIn(ooChildCol.column_name, ids),
                  null,
                  { raw: true },
                );
                return rows.map((r) => r[childTable.primaryKey.column_name]);
              },
            });
          }
          break;
      }
    }

    // remove FileReferences for attachment fields
    const attachmentColumns = columns.filter(
      (c) => c.uidt === UITypes.Attachment,
    );

    metaQueries.push(async ({ rows }) => {
      const fileReferenceIds: string[] = [];
      for (const row of rows) {
        for (const c of attachmentColumns) {
          if (row[c.column_name]) {
            try {
              let attachments;
              if (typeof row[c.column_name] === 'string') {
                attachments = JSON.parse(row[c.column_name]);
              }

              if (Array.isArray(attachments)) {
                for (const attachment of attachments) {
                  if (attachment.id) {
                    fileReferenceIds.push(attachment.id);
                  }
                }
              }
            } catch (e) {
              // ignore error
            }
          }
        }
      }
      if (isSoftDelete) {
        await FileReference.softDelete(
          this.baseModel.context,
          fileReferenceIds,
        );
      } else {
        await FileReference.delete(this.baseModel.context, fileReferenceIds);
      }
    });

    // remove FileReferences for SmartText cells
    //
    // SmartText image / file refs are scoped by (fk_model_id, fk_column_id,
    // fk_row_id) — the cell-keyed attachment proxy resolves them by that triple.
    // The attachment-column path above doesn't visit them because the refs
    // live in `nc_row_meta` (PM JSON), not in the cell column. Without this
    // block, deleting rows leaks both the FileReference rows and the
    // underlying storage objects.
    const smartTextColumns = columns.filter((c) => isSmartText(c));
    if (smartTextColumns.length > 0) {
      const smartTextColumnIds = smartTextColumns
        .map((c) => c.id)
        .filter(Boolean) as string[];
      const primaryKeys = this.baseModel.model.primaryKeys;
      metaQueries.push(async ({ rows }) => {
        if (!rows.length || !smartTextColumnIds.length) return;
        const rowIds = rows
          .map((row) => getCompositePkValue(primaryKeys, row))
          .filter((v) => v != null && v !== '')
          .map(String);
        if (!rowIds.length) return;
        if (isSoftDelete) {
          await FileReference.bulkSoftDeleteForCells(
            this.baseModel.context,
            this.baseModel.model.id,
            smartTextColumnIds,
            rowIds,
          );
        } else {
          await FileReference.bulkDeleteForCells(
            this.baseModel.context,
            this.baseModel.model.id,
            smartTextColumnIds,
            rowIds,
          );
        }
      });
    }

    // Capture one timestamp for the whole bulkAll invocation so every chunk —
    // and every linked-record LMT propagation inside each chunk — stamps rows
    // with the same LastModifiedTime. Without this, each 100-row chunk plus
    // each per-link updateLastModified() call would get its own now(), and
    // grouping on (LastModifiedBy, LastModifiedTime) would split one logical
    // delete into many events in the trash UI.
    const operationNow = this.baseModel.now();

    // delete (or soft-delete) the rows in table
    execQueries.push(({ trx, qb, ids }) => {
      if (isSoftDelete) {
        // Soft-delete: mark rows as deleted instead of removing them
        // Also stamp LastModifiedTime/LastModifiedBy so the trash UI shows who deleted and when
        const softDeletePayload: Record<string, any> = {
          [deletedColumn.column_name]: deletedColValue(trx, true),
        };
        const lmtCol = columns.find(
          (c) => c.uidt === UITypes.LastModifiedTime && c.system,
        );
        const lmbCol = columns.find(
          (c) => c.uidt === UITypes.LastModifiedBy && c.system,
        );
        if (lmtCol) softDeletePayload[lmtCol.column_name] = operationNow;
        if (lmbCol) softDeletePayload[lmbCol.column_name] = cookie?.user?.id;

        if (this.baseModel.model.primaryKeys.length === 1) {
          return [
            (this.isDbExternal ? qb : qb.transacting(trx))
              .whereIn(this.baseModel.model.primaryKey.column_name, ids)
              .update(softDeletePayload),
          ];
        } else {
          return ids.map((id) =>
            (this.isDbExternal ? qb : qb.transacting(trx))
              .where(_wherePk(this.baseModel.model.primaryKeys, id))
              .update(softDeletePayload),
          );
        }
      } else {
        if (this.baseModel.model.primaryKeys.length === 1) {
          return [
            (this.isDbExternal ? qb : qb.transacting(trx))
              .whereIn(this.baseModel.model.primaryKey.column_name, ids)
              .del(),
          ];
        } else {
          return ids.map((id) =>
            (this.isDbExternal ? qb : qb.transacting(trx))
              .where(_wherePk(this.baseModel.model.primaryKeys, id))
              .del(),
          );
        }
      }
    });
    return {
      metaQueries,
      // TODO: exec queries returned can be
      // modified to just a single object and not array
      // inside, it'll promise.all
      execQueries,
      linkedRecordUpdates,
      source,
      qb,
      attachmentColumns,
      filterObj,
      isSoftDelete,
      operationNow,
    };
  }

  /**
   * Deletes every chunk in one transaction. Returns the chunks that were
   * committed and, on failure, the error; the caller runs the after-commit
   * work for the committed chunks before it rethrows.
   */
  async executeBulkAll({
    execQueries,
    chunks,
    qb,
  }: {
    execQueries: ExecQueryType[];
    chunks: BulkAllChunk[];
    qb: any;
    /** No after-delete hooks will run for these chunks. */
    skipHooks?: boolean;
  }): Promise<BulkAllResult> {
    const trx = await this.baseModel.dbDriver.transaction();
    try {
      for (const { ids, rows } of chunks) {
        for (const execQuery of execQueries) {
          await Promise.all(execQuery({ trx, qb: qb.clone(), ids, rows }));
        }
      }
      await trx.commit();
    } catch (ex) {
      await trx.rollback();
      return { committed: [], error: ex };
    }
    return { committed: chunks };
  }

  async bulkAll(params: {
    cookie: NcRequest;
    skip_hooks?: boolean;
    args: {
      where?: string;
      filterArr?: Filter[];
      viewId?: string;
      skipPks?: string;
      search?: string;
      searchTz?: string;
      permanentDelete?: boolean;
    };
  }) {
    const { skip_hooks = false, cookie } = params;
    const {
      metaQueries,
      execQueries,
      linkedRecordUpdates,
      qb,
      filterObj,
      attachmentColumns,
      isSoftDelete,
      operationNow,
    } = await this.prepareBulkDeleteAll(params);

    const bulkAuditEvent = isSoftDelete
      ? AuditV1OperationTypes.DATA_BULK_SOFT_DELETE
      : AuditV1OperationTypes.DATA_BULK_DELETE;
    const rowAuditEvent = isSoftDelete
      ? AuditV1OperationTypes.DATA_SOFT_DELETE
      : AuditV1OperationTypes.DATA_DELETE;

    const limit = 100;
    const primaryKeys = this.baseModel.model.primaryKeys;

    // paginate all the records and find file reference ids
    const selectQb = qb
      .clone()
      .select(
        attachmentColumns
          .map((c) => c.column_name)
          .concat(primaryKeys.map((pk) => pk.column_name)),
      );
    if (primaryKeys.length) {
      selectQb.orderBy(primaryKeys.map((pk) => pk.column_name));
    }

    // Read every chunk first, then delete them all in one transaction, so the
    // delete applies in full or not at all. Nothing in the transaction reads
    // meta: on sqlite that would wait on the connection the transaction holds.
    // A single PK pages by key, so rows written mid-scan don't shift pages;
    // composite PKs fall back to OFFSET.
    const keyColumn =
      primaryKeys.length === 1 ? primaryKeys[0].column_name : null;
    const chunks: BulkAllChunk[] = [];
    let lastKey: unknown;
    for (let offset = 0; ; offset += limit) {
      const pageQb = selectQb.clone().limit(limit + 1);
      if (!keyColumn) pageQb.offset(offset);
      else if (lastKey !== undefined) pageQb.where(keyColumn, '>', lastKey);

      const rows = await this.baseModel.execAndParse(pageQb, null, {
        raw: true,
      });

      if (rows.length === 0) {
        break;
      }

      const lastPage = rows.length <= limit;
      if (!lastPage) rows.pop();
      if (keyColumn) lastKey = rows[rows.length - 1][keyColumn];

      const chunkPrimaryKeyObjects = rows.map((row) => {
        const primaryData = {};

        for (const pk of primaryKeys) {
          primaryData[pk.title] = row[pk.column_name];
        }
        return primaryData;
      }) as any[];
      const ids =
        primaryKeys.length > 1
          ? chunkPrimaryKeyObjects
          : chunkPrimaryKeyObjects.map(
              (row) => row[this.baseModel.model.primaryKey.title],
            );

      // Collect linked IDs before the delete destroys the link data
      const notifications: BulkAllChunk['notifications'] = [];
      for (const entry of linkedRecordUpdates) {
        try {
          const linkedIds = await entry.getLinkedIds(ids);
          if (linkedIds.length > 0) {
            notifications.push({
              baseModel: entry.baseModel,
              model: entry.model,
              ids: linkedIds,
              colId: entry.column.id,
            });
          }
        } catch (e) {
          // Don't fail the delete if linked record collection fails
          this.logger.warn(
            `Failed to collect linked ids for column ${entry.column.id}: ${e.message}`,
          );
        }
      }

      chunks.push({
        ids,
        rows,
        records: await this.baseModel.list(
          {
            pks: ids
              .map((id) => getCompositePkValue(primaryKeys, id))
              .join(','),
          },
          {
            limitOverride: ids.length,
            ignoreViewFilterAndSort: true,
          },
        ),
        notifications,
      });

      if (lastPage) {
        break;
      }
    }

    if (!chunks.length) return [];

    const { committed, error } = await this.executeBulkAll({
      execQueries,
      chunks,
      qb,
      skipHooks: skip_hooks,
    });

    const response = [];
    for (const { ids, rows, records, notifications } of committed) {
      response.push(...records);

      for (const metaQuery of metaQueries) {
        await metaQuery({ qb: qb.clone(), ids, rows });
      }

      for (const entry of notifications) {
        try {
          await entry.baseModel.updateLastModified({
            model: entry.model,
            rowIds: entry.ids,
            cookie,
            updatedColIds: [entry.colId].filter(Boolean),
            timestamp: operationNow,
          });
          await entry.baseModel.broadcastLinkUpdates(
            entry.ids,
            linkedRecordColumnIds(entry, this.baseModel.model.id),
          );
        } catch (e) {
          // Don't fail the delete if linked record updates fail
          this.logger.warn(
            `Failed to notify linked records for column ${entry.colId}: ${e.message}`,
          );
        }
      }

      if (!skip_hooks) {
        await this.baseModel.afterBulkDelete(
          records,
          cookie,
          true,
          bulkAuditEvent,
          rowAuditEvent,
        );
      } else if (records.length) {
        // The after hook queues them otherwise; without it their cells stay.
        await this.baseModel.trackSearchIndexChange(records);
      }
    }

    if (committed.length) {
      // insert records updating record details to audit table
      await this.baseModel.bulkAudit({
        qb: qb.clone(),
        conditions: filterObj,
        req: cookie,
        event: bulkAuditEvent,
      });
    }

    if (isSoftDelete && response.length > 0) {
      await this.baseModel.afterSoftDeleteCompleted({ cookie, operationNow });
    }

    if (error) throw error;

    return response;
  }

  async permanentDeleteByIds(
    rowIds: string[],
    cookie: NcRequest,
    isBulkAllOperation = false,
    options: PermanentDeleteOptions = {},
  ) {
    const columns = await this.baseModel.model.getColumns();
    const source = await this.baseModel.getSource();
    const isMeta = source.isMeta();

    const execQueries: ExecQueryType[] = [];
    const metaQueries: MetaQueryType[] = [];

    for (const column of this.baseModel.model.columns) {
      if (!isMeta || this.baseModel.model.primaryKeys.length > 1) break;
      if (!isLinksOrLTAR(column)) continue;

      const colOptions =
        await column.getColOptions<LinkToAnotherRecordColumn>();

      if (!colOptions) {
        this.logger.warn(
          `permanentDeleteByIds: skipping link cleanup for column ${column.id} — missing relation options (orphaned link)`,
        );
        continue;
      }

      const { mmContext, childContext } =
        await colOptions.getParentChildContext();

      // Skip V1 BT — deleted record is the child; parent's FK is unaffected
      // V2 BT uses junction tables (isMMOrMMLike=true), so junction rows need cleanup
      if (colOptions.type === 'bt' && !isMMOrMMLike(column)) {
        continue;
      }

      const childColumn = await colOptions.getChildColumn();
      const parentColumn = await colOptions.getParentColumn();
      if (!childColumn || !parentColumn) {
        this.logger.warn(
          `permanentDeleteByIds: skipping link cleanup for column ${column.id} — related FK column missing (orphaned link)`,
        );
        continue;
      }
      const parentTable = await parentColumn.getModel();
      const childTable = await childColumn.getModel();
      if (!childTable || !parentTable) {
        this.logger.warn(
          `permanentDeleteByIds: skipping link cleanup for column ${column.id} — related table missing (orphaned link)`,
        );
        continue;
      }
      await childTable.getColumns();
      await parentTable.getColumns();

      const childBaseModel = await Model.getBaseModelSQL(childContext, {
        model: childTable,
        dbDriver: this.baseModel.dbDriver,
      });

      const childTn = childBaseModel.getTnPath(childTable);

      const relationType = isMMOrMMLike(column) ? 'mm' : colOptions.type;
      switch (relationType) {
        case 'mm':
          {
            const vChildCol = await colOptions.getMMChildColumn();
            const vTable = await colOptions.getMMModel();
            if (!vChildCol || !vTable) {
              this.logger.warn(
                `permanentDeleteByIds: skipping mm cleanup for column ${column.id} — junction table missing (orphaned link)`,
              );
              break;
            }
            const assocBaseModel = await Model.getBaseModelSQL(mmContext, {
              model: vTable,
              dbDriver: this.baseModel.dbDriver,
            });
            const vTn = assocBaseModel.getTnPath(vTable);

            execQueries.push(({ trx, ids }) => [
              trx(vTn).whereIn(vChildCol.column_name, ids).delete(),
            ]);
          }
          break;
        case 'hm':
          {
            const relatedTable = await colOptions.getRelatedTable();
            if (!relatedTable || relatedTable.mm) {
              break;
            }

            const childColumn = await Column.get(childContext, {
              colId: colOptions.fk_child_column_id,
            });
            if (!childColumn) break;

            execQueries.push(({ trx, ids }) => {
              const query = trx(childTn)
                .whereIn(childColumn.column_name, ids)
                .update({
                  [childColumn.column_name]: null,
                });
              return [query];
            });
          }
          break;
        case 'oo':
          {
            if (column.meta?.bt) {
              // BT-side: FK on deleted record — nothing to clean
              break;
            }
            // HM-side: null FK on child
            const ooRelatedTable = await colOptions.getRelatedTable();
            if (!ooRelatedTable || ooRelatedTable.mm) break;

            const ooChildColumn = await Column.get(childContext, {
              colId: colOptions.fk_child_column_id,
            });
            if (!ooChildColumn) break;

            execQueries.push(({ trx, ids }) => {
              const query = trx(childTn)
                .whereIn(ooChildColumn.column_name, ids)
                .update({ [ooChildColumn.column_name]: null });
              return [query];
            });
          }
          break;
      }
    }

    // remove FileReferences for attachment fields
    const attachmentColumns = columns.filter(
      (c) => c.uidt === UITypes.Attachment,
    );

    metaQueries.push(async ({ rows }) => {
      const fileReferenceIds: string[] = [];
      for (const row of rows) {
        for (const c of attachmentColumns) {
          if (row[c.column_name]) {
            try {
              let attachments;
              if (typeof row[c.column_name] === 'string') {
                attachments = JSON.parse(row[c.column_name]);
              }

              if (Array.isArray(attachments)) {
                for (const attachment of attachments) {
                  if (attachment.id) {
                    fileReferenceIds.push(attachment.id);
                  }
                }
              }
            } catch (e) {
              // ignore error
            }
          }
        }
      }
      await FileReference.delete(this.baseModel.context, fileReferenceIds);
    });

    // remove FileReferences for SmartText cells (permanent-delete path).
    // SmartText image / file refs live in nc_row_meta keyed by
    // (fk_model_id, fk_column_id, fk_row_id) — not on the cell column —
    // so the attachment block above doesn't visit them.
    const permSmartTextColumns = columns.filter((c) => isSmartText(c));
    if (permSmartTextColumns.length > 0) {
      const permSmartTextColumnIds = permSmartTextColumns
        .map((c) => c.id)
        .filter(Boolean) as string[];
      const permPrimaryKeys = this.baseModel.model.primaryKeys;
      metaQueries.push(async ({ rows }) => {
        if (!rows.length || !permSmartTextColumnIds.length) return;
        const rowIdsForCells = rows
          .map((row) => getCompositePkValue(permPrimaryKeys, row))
          .filter((v) => v != null && v !== '')
          .map(String);
        if (!rowIdsForCells.length) return;
        await FileReference.bulkDeleteForCells(
          this.baseModel.context,
          this.baseModel.model.id,
          permSmartTextColumnIds,
          rowIdsForCells,
        );
      });
    }

    // Hard-delete the rows
    execQueries.push(({ trx, qb, ids }) => {
      if (this.baseModel.model.primaryKeys.length === 1) {
        return [
          (this.isDbExternal ? qb : qb.transacting(trx))
            .whereIn(this.baseModel.model.primaryKey.column_name, ids)
            .del(),
        ];
      } else {
        return ids.map((id) =>
          (this.isDbExternal ? qb : qb.transacting(trx))
            .where(_wherePk(this.baseModel.model.primaryKeys, id))
            .del(),
        );
      }
    });

    const qb = this.baseModel.dbDriver(this.baseModel.tnPath);

    const ids =
      this.baseModel.model.primaryKeys.length > 1
        ? rowIds.map((id) => {
            const pkObj = {};
            const pkValues = id
              .split('___')
              .map((val) => val.replaceAll('\\_', '_'));
            this.baseModel.model.primaryKeys.forEach((pk, i) => {
              pkObj[pk.title] = pkValues[i];
            });
            return pkObj;
          })
        : rowIds;

    const oldRecords = await this.baseModel.chunkList({
      pks: rowIds,
      deletedOnly: !options.includeLive,
      ...(options.includeLive ? { ignoreRls: true } : {}),
    });
    if (options.includeLive && !oldRecords.length) return [];

    // Strict-equality check (`oldRecords.length !== rowIds.length`) caused the
    // base-trash cleanup processor to retry the same trash entries indefinitely
    // in production. Race scenarios that drop the count:
    //   - A concurrent restore activated some of the rows since the trash
    //     handler's `nextBatch` query selected them.
    //   - A prior partial-success run hard-deleted some rows; the remaining
    //     rowIds in the entry's batch no longer exist anywhere.
    //   - User opened the trash UI and hard-deleted a subset manually.
    // In all cases the right behavior is to proceed with what we found, not
    // to throw `recordNotTrashed` and retry forever. Throw only when ZERO
    // matching trashed rows survive — there is genuinely nothing to delete
    // and the caller (handler.permanentDelete) should bubble it up so the
    // trash entry's cleanup_retry_count records the dead-end state.
    if (oldRecords.length === 0) {
      NcError.get(this.baseModel.context).recordNotTrashed();
    }
    if (oldRecords.length !== rowIds.length) {
      this.logger.warn(
        `permanentDeleteByIds: ${rowIds.length - oldRecords.length} of ${
          rowIds.length
        } target rows are no longer trashed (restored or already hard-deleted). ` +
          `Proceeding with the ${oldRecords.length} that remain.`,
      );
    }
    // Narrow the ids list to only the rows we actually have, so the delete
    // query targets the same set we'll report in `oldRecords`.
    const survivingIds =
      oldRecords.length === rowIds.length
        ? ids
        : this.baseModel.model.primaryKeys.length > 1
        ? oldRecords.map((r) =>
            this.baseModel.model.primaryKeys.reduce((acc, pk) => {
              acc[pk.title] = r[pk.column_name];
              return acc;
            }, {} as Record<string, any>),
          )
        : oldRecords.map((r) => r[this.baseModel.model.primaryKey.column_name]);

    const rows = oldRecords;

    const trx = await this.baseModel.dbDriver.transaction();
    try {
      for (const execQuery of execQueries) {
        await Promise.all(
          execQuery({ trx, qb: qb.clone(), ids: survivingIds, rows }),
        );
      }
      await trx.commit();
    } catch (ex) {
      await trx.rollback();
      this.logger.error(ex.message);
      throw ex;
    }

    for (const metaQuery of metaQueries) {
      await metaQuery({ qb: qb.clone(), ids: survivingIds, rows });
    }

    await this.baseModel.afterBulkDelete(
      oldRecords,
      cookie,
      isBulkAllOperation,
      AuditV1OperationTypes.DATA_BULK_PERMANENT_DELETE,
      AuditV1OperationTypes.DATA_DELETE,
    );

    return oldRecords;
  }
}
