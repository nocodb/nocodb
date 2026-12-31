import { Logger } from '@nestjs/common';
import {
  coerceOracleReturnedPk,
  dataWrapper,
  formMappingColumns,
  populatePk,
} from 'src/helpers/dbHelpers';
import {
  isAttachment,
  isLinksOrLTAR,
  NcApiVersion,
  type NcRequest,
} from 'nocodb-sdk';
import { AttachmentUrlUploadPreparator } from './attachment-url-upload-preparator';
import { broadcastNestedLinkRefRows } from './nested-link-preparator';
import type { Knex } from 'knex';
import type { Column } from 'src/models';
import type { IBaseModelSqlV2 } from '../IBaseModelSqlV2';
import type { DisplacedRecord } from '~/command-registry/types';
import type { NestedLinkLastModifiedEntry } from './nested-link-preparator';
import {
  mssqlBuildBulkInsertWithCapture,
  mssqlChunkSize,
  mssqlNeedsIdentityInsert,
  mssqlTableHasTriggers,
} from '~/db/BaseModelSqlv2/mssql-insert-sql';
import { withRecordIndex } from '~/db/BaseModelSqlv2/with-record-index';
import { handleUniqueConstraintError } from '~/helpers/uniqueConstraintErrorHandler';
import { handleConstraintError } from '~/helpers/constraintErrorHandler';
import { captureForTrace } from '~/decorators/trace-command.decorator';
import { isReplay } from '~/helpers/replayScope';
import { captureNestedLinkHooks } from '~/db/BaseModelSqlv2/add-remove-links';
import { isSearchIndexTracked } from '~/db/search/searchIndex';

const logger = new Logger('BaseModelSqlv2');

export const baseModelInsert = (baseModel: IBaseModelSqlV2) => {
  const single = async (
    data,
    request: NcRequest,
    trx?,
    _disableOptimization = false,
  ) => {
    let insertObj: Record<string, any> | undefined;
    try {
      const columns = await baseModel.model.getColumns();
      const dbDataWrapper = dataWrapper(data);
      // exclude auto increment columns in body
      for (const col of columns) {
        if (col.ai) {
          const keyName = dbDataWrapper.getColumnKeyName(col);

          if (data[keyName]) {
            delete data[keyName];
          }
        }
      }

      await populatePk(baseModel.context, baseModel.model, data);

      // todo: filter based on view
      insertObj = await baseModel.model.mapAliasToColumn(
        data,
        baseModel.clientMeta,
        baseModel.dbDriver,
        columns,
      );

      await baseModel.validate(insertObj, columns);

      if ('beforeInsert' in baseModel) {
        await baseModel.beforeInsert(insertObj, request);
      }

      await baseModel.prepareNocoData(insertObj, true, request);

      let response;
      // const driver = trx ? trx : baseModel.dbDriver;

      // Oracle has no `DEFAULT VALUES` / column-less `VALUES (default)`: an empty
      // insert object compiles to `insert into "t" () values (default)` and fails
      // with ORA-00947 (not enough values). Pin the PK to DEFAULT so it becomes a
      // valid `insert into "t" ("PK") values (DEFAULT)` — other columns take their
      // own defaults, and an identity/sequence-trigger PK is generated as usual.
      if (
        baseModel.isOracle &&
        insertObj &&
        Object.keys(insertObj).length === 0 &&
        baseModel.model.primaryKey
      ) {
        insertObj[baseModel.model.primaryKey.column_name] =
          baseModel.dbDriver.raw('DEFAULT');
      }

      const query = baseModel.dbDriver(baseModel.tnPath).insert(insertObj);
      // pg + mssql both support inline RETURNING/OUTPUT. knex's mssql
      // dialect translates `.returning('col as alias')` to
      // `OUTPUT INSERTED.[col] AS [alias]`, returning the same
      // `[{ alias: value }]` shape the downstream extractor expects.
      // Without this, mssql falls into the generic else-branch (shaped
      // for mysql's `insertId`) and `extractCompositePK` returns '' →
      // ERR_INVALID_PK_VALUE.
      // NOT oracle: its RETURNING…INTO clause needs driver out-binds, which
      // the stringified execAndParse pipeline can't carry — `toQuery()`
      // serializes the out-bind as a literal and execution fails with
      // NJS-098. Oracle takes the MAX() fallback below instead.
      if ((baseModel.isPg || baseModel.isMssql) && baseModel.model.primaryKey) {
        query.returning(
          `${baseModel.model.primaryKey.column_name} as ${baseModel.model.primaryKey.id}`,
        );

        if (baseModel.isMssql) {
          // MSSQL: AI columns are stripped above (line ~33), so
          // IDENTITY_INSERT only matters when caller explicitly bypasses
          // that strip (rare; left here defensively). Triggers always
          // require the OUTPUT-INTO pattern.
          const aiColName =
            baseModel.model.columns?.find((c) => c.ai)?.column_name ?? null;
          const explicitIdentity = mssqlNeedsIdentityInsert(
            [insertObj],
            aiColName,
          );
          const hasTriggers = await mssqlTableHasTriggers(baseModel);
          if (hasTriggers || explicitIdentity) {
            const sql = mssqlBuildBulkInsertWithCapture({
              knex: baseModel.dbDriver,
              tnPath: baseModel.tnPath,
              rows: [insertObj],
              pkCols: baseModel.model.primaryKeys ?? [],
              explicitIdentity,
              aliasField: 'id', // single-row path expects `col.id` keys
            });
            response = await baseModel.execAndParse(sql, null, { raw: true });
          } else {
            response = await baseModel.execAndParse(query, null, { raw: true });
          }
        } else {
          response = await baseModel.execAndParse(query, null, { raw: true });
        }
      }

      const ai = baseModel.model.columns.find((c) => c.ai);

      let ag: Column;
      if (!ai) ag = baseModel.model.columns.find((c) => c.meta?.ag);

      // handle if autogenerated primary key is used
      if (ag) {
        if (!response) {
          await baseModel.execAndParse(query);
        }
        response = await baseModel.readByPk(
          baseModel.extractCompositePK({
            rowId: insertObj[ag.column_name],
            insertObj,
            ag,
            ai,
          }),
          false,
          {},
          { ignoreView: true, getHiddenColumn: true },
        );
      } else if (
        !response ||
        (typeof response?.[0] !== 'object' && response?.[0] !== null)
      ) {
        let id;
        if (response?.length) {
          id = response[0];
        } else {
          const res = await baseModel.execAndParse(query, null, {
            raw: true,
            first: true,
          });
          id = res?.id ?? res?.insertId ?? res;
        }

        if (ai) {
          if (baseModel.isSqlite) {
            // sqlite doesnt return id after insert
            id = (
              await baseModel.execAndParse(
                baseModel
                  .dbDriver(baseModel.tnPath)
                  .select(ai.column_name)
                  .max(ai.column_name, { as: '__nc_ai_id' }),
                null,
                { raw: true, first: true },
              )
            )?.__nc_ai_id;
          } else if (
            baseModel.isSnowflake ||
            baseModel.isDatabricks ||
            baseModel.isOracle
          ) {
            id = (
              await baseModel.execAndParse(
                baseModel.dbDriver(baseModel.tnPath).max(ai.column_name, {
                  as: '__nc_ai_id',
                }),
                null,
                { raw: true, first: true },
              )
            ).__nc_ai_id;
          }
          response = await baseModel.readByPk(
            baseModel.extractCompositePK({ rowId: id, insertObj, ag, ai }),
            false,
            {},
            { ignoreView: true, getHiddenColumn: true },
          );
        } else {
          response = data;
        }
      } else if (ai) {
        const id = Array.isArray(response)
          ? response?.[0]?.[ai.id]
          : response?.[ai.id];
        response = await baseModel.readByPk(
          baseModel.extractCompositePK({ rowId: id, insertObj, ag, ai }),
          false,
          {},
          { ignoreView: true, getHiddenColumn: true },
        );
      }

      await baseModel.afterInsert({
        data: response,
        insertData: data,
        req: request,
      });

      await baseModel.statsUpdate({
        count: 1,
      });

      return Array.isArray(response) ? response[0] : response;
    } catch (e: any) {
      // Handle unique constraint violations - this will throw if it's a unique constraint error
      await handleUniqueConstraintError({
        error: e,
        baseModel: baseModel,
        insertData: insertObj || data,
      });
      await baseModel.errorInsert(e, data, request);
      await handleConstraintError({ error: e, baseModel });
      throw e;
    }
  };
  const bulk = async (
    datas: any[],
    {
      chunkSize: _chunkSize = 100,
      cookie,
      foreign_key_checks = true,
      skip_hooks = false,
      raw = false,
      insertOneByOneAsFallback = false,
      isSingleRecordInsertion = false,
      typecast = false,
      allowSystemColumn = false,
      undo = false,
      apiVersion = NcApiVersion.V2,
      onInsertedPks,
      skipPermissionCheck = false,
      skipAttachmentOwnershipCheck = false,
      keepSystemTimestamps = false,
      keepSystemUsers = false,
      triggerLinkUpdateHooks = false,
      formColumns,
    }: {
      chunkSize?: number;
      cookie?: NcRequest;
      foreign_key_checks?: boolean;
      skip_hooks?: boolean;
      raw?: boolean;
      insertOneByOneAsFallback?: boolean;
      isSingleRecordInsertion?: boolean;
      allowSystemColumn?: boolean;
      typecast?: boolean;
      undo?: boolean;
      apiVersion?: NcApiVersion;
      /**
       * Runtime-only sink invoked with the inserted rows' primary keys in
       * insertion order. Used by file import to correlate each inserted row
       * back to its source LTAR cell. Forces pk-bearing ordered responses
       * (PG `returning` even in raw mode; mysql/sqlite one-by-one) so the
       * order is reliable — unlike the `list({pks})` re-read which does not
       * preserve order.
       */
      onInsertedPks?: (pks: (string | number)[]) => void;
      /** Consumed by the EE override to skip per-field edit-permission checks. */
      skipPermissionCheck?: boolean;
      /** Trusted internal copy paths only — see `prepareNocoData`. */
      skipAttachmentOwnershipCheck?: boolean;
      /** Trusted internal copy paths only — see `prepareNocoData`. */
      keepSystemTimestamps?: boolean;
      /** Trusted internal copy paths only — see `prepareNocoData`. */
      keepSystemUsers?: boolean;
      /** Fire update hooks on the records the nested links change — user writes only */
      triggerLinkUpdateHooks?: boolean;
      /** Map only these columns (and the pks), by title or id — see `nestedInsert`. */
      formColumns?: Column[];
    } = {},
  ) => {
    // The after-insert hooks read the inserted rows back by pk. In raw mode the
    // usual MySQL pk-wrapping below can't run (it needs the ai/ag columns the
    // non-raw branch resolves), so force pk capture to get pk-bearing responses
    // out of the insert itself.
    const capturePks =
      typeof onInsertedPks === 'function' || (raw && !skip_hooks);
    // Indexed tables need the inserted pks, or every row is re-indexed.
    const returnPksForSearch =
      baseModel.isPg && isSearchIndexTracked(baseModel.model);
    let trx;
    try {
      const insertDatas = raw ? datas : [];
      const postInsertOpsMap: Record<
        number,
        ((rowId: any, trx?: Knex | Knex.Transaction) => Promise<string>)[]
      > = {};
      // Ops that must not run until the insert is visible to other connections
      // — see AttachmentUrlUploadPreparator. Keyed by row index like
      // postInsertOpsMap, but drained after `trx.commit()`.
      const postCommitOpsMap: Record<
        number,
        ((rowId: any) => Promise<void>)[]
      > = {};
      const preInsertOps: ((
        trx?: Knex | Knex.Transaction,
      ) => Promise<string>)[] = [];
      // Accumulator for displacement capture across the row loop. The
      // capture-closures in `preInsertOps` push into their own
      // `operations.displacedRecords` reference when `runOps` fires; we
      // keep those references here and drain them post-runOps so the
      // trace decorator sees the union across every row.
      const displacedRecords: DisplacedRecord[] = [];
      const displacedRecordRefs: DisplacedRecord[][] = [];
      const nestedLinkEntries: NestedLinkLastModifiedEntry[] = [];
      let aiPkCol: Column;
      let agPkCol: Column;
      let columns: Column[];

      if (!raw) {
        columns = await baseModel.model.getColumns();

        const order = await baseModel.getHighestOrderInTable();
        const nestedCols = columns.filter((c) => isLinksOrLTAR(c));
        const attachmentCols = columns.filter((c) => isAttachment(c));
        const mapColumns = formMappingColumns(baseModel.model, formColumns);

        for (const [index, d] of datas.entries()) {
          const insertObj = await withRecordIndex(
            baseModel.context,
            index,
            datas.length,
            async () => {
              const insertObj = await baseModel.handleValidateBulkInsert(
                d,
                mapColumns ?? columns,
                {
                  allowSystemColumn,
                  undo,
                  typecast,
                  byTitleOrId: !!mapColumns,
                },
              );

              await baseModel.prepareNocoData(insertObj, true, cookie, null, {
                ncOrder: order?.plus(index),
                undo,
                allowSystemColumn,
                skipPermissionCheck,
                skipAttachmentOwnershipCheck,
              });
              return insertObj;
            },
          );

          // prepare nested link data for insert only if it is single record insertion
          if (isSingleRecordInsertion || apiVersion === NcApiVersion.V3) {
            const operations = await baseModel.prepareNestedLinkQb({
              nestedCols,
              data: d,
              insertObj,
              req: cookie,
            });

            postInsertOpsMap[index] = operations.postInsertOps;
            preInsertOps.push(...operations.preInsertOps);
            // Keep the array reference — closures inside preInsertOps
            // push into it when `runOps` fires below. Reading `.length`
            // here would be 0 (closures haven't run yet).
            displacedRecordRefs.push(operations.displacedRecords);
            nestedLinkEntries.push(...operations.postInsertLastModifiedEntries);
          }
          if (attachmentCols.length > 0) {
            const attachmentOperations =
              await new AttachmentUrlUploadPreparator().prepareAttachmentUrlUpload(
                baseModel,
                {
                  attachmentCols,
                  data: insertObj,
                  req: cookie,
                },
              );
            postCommitOpsMap[index] = [
              ...(postCommitOpsMap[index] ?? []),
              ...(attachmentOperations.postCommitOps ?? []),
            ];
          }

          insertDatas.push(insertObj);
        }

        aiPkCol = baseModel.model.primaryKeys.find((pk) => pk.ai);
        agPkCol = baseModel.model.primaryKeys.find((pk) => pk.meta?.ag);
      } else {
        columns = await baseModel.model.getColumns();

        const order = await baseModel.getHighestOrderInTable();

        await Promise.all(
          insertDatas.map(
            async (d, i) =>
              await baseModel.prepareNocoData(d, true, cookie, null, {
                raw,
                undo: undo,
                ncOrder: order?.plus(i),
                allowSystemColumn,
                skipPermissionCheck,
                skipAttachmentOwnershipCheck,
                keepSystemTimestamps,
                keepSystemUsers,
              }),
          ),
        );
      }

      if ('beforeBulkInsert' in baseModel) {
        await baseModel.beforeBulkInsert(insertDatas, cookie, {
          allowSystemColumn,
        });
      }

      // await baseModel.beforeInsertb(insertDatas, null);

      // fallbacks to `10` if database client is sqlite
      // to avoid `too many SQL variables` error
      // refer : https://www.sqlite.org/limits.html
      const chunkSize = baseModel.isSqlite ? 10 : _chunkSize;

      // Read the linked records before any link op runs
      const fireLinkHooks =
        triggerLinkUpdateHooks && !skip_hooks
          ? await captureNestedLinkHooks({
              baseModel,
              entries: nestedLinkEntries,
              req: cookie,
            })
          : null;

      trx = await baseModel.dbDriver.transaction();

      if (!foreign_key_checks) {
        if (baseModel.isPg) {
          await trx.raw('set session_replication_role to replica;');
        } else if (baseModel.isMySQL) {
          await trx.raw('SET foreign_key_checks = 0;');
        }
      }

      await baseModel.runOps(
        preInsertOps.map((f) => f(trx)),
        trx,
      );

      // Drain each row's `operations.displacedRecords` reference now that
      // the capture-closures in preInsertOps have populated them. Spreading
      // these any earlier (e.g. inside the row loop) would see empty arrays
      // because the closures hadn't fired yet.
      for (const ref of displacedRecordRefs) {
        if (ref?.length) displacedRecords.push(...ref);
      }

      // Deposit displacement capture for the trace decorator. The
      // capture-ops in preInsertOps populated each row's array during
      // Promise.all (parallel SELECTs), then runOps walked the mutating
      // query strings serially — so reads precede writes.
      // Skipped under replay (replay reads from meta.extra).
      if (displacedRecords.length > 0 && !isReplay()) {
        captureForTrace('displacedRecords', displacedRecords);
      }

      let responses;

      // insert one by one as fallback to get ids for sqlite and mysql.
      // also forced when the caller needs inserted pks (onInsertedPks) since
      // those engines can't `returning` from a batch insert.
      if (
        (insertOneByOneAsFallback || capturePks) &&
        (baseModel.isSqlite || baseModel.isMySQL)
      ) {
        // sqlite and mysql doesn't support returning, so insert one by one and return ids
        responses = [];

        for (const insertData of insertDatas) {
          const query = trx(baseModel.tnPath).insert(insertData);
          let id = (await query)[0];

          if (agPkCol) {
            id = insertData[agPkCol.column_name];
          }

          responses.push(
            baseModel.extractCompositePK({
              rowId: id,
              ai: aiPkCol,
              ag: agPkCol,
              insertObj: insertData,
              force: true,
            }) || insertData,
          );
        }
      } else {
        const returningObj: Record<string, string> = {};

        for (const col of baseModel.model.primaryKeys) {
          returningObj[col.title] = col.column_name;
        }

        const mssqlAiColName =
          baseModel.isMssql && insertDatas.length
            ? baseModel.model.columns?.find((c) => c.ai)?.column_name ?? null
            : null;
        const mssqlExplicitIdentity = mssqlNeedsIdentityInsert(
          insertDatas,
          mssqlAiColName,
        );

        if (!raw && baseModel.isMssql && insertDatas.length) {
          // MSSQL bulk path — uses the OUTPUT-INTO-table-variable pattern
          // that's safe across all three quirks (triggers, IDENTITY_INSERT,
          // 2100-param cap). See `mssql-insert-sql.ts` for the SQL shape.
          const chunk = mssqlChunkSize(insertDatas, chunkSize);
          const hasTriggers = await mssqlTableHasTriggers(baseModel);

          // Standard path still uses knex's .returning() when neither
          // triggers nor explicit identity is in play — faster and exercises
          // the well-trodden code path.
          if (!hasTriggers && !mssqlExplicitIdentity) {
            responses = await trx
              .batchInsert(baseModel.tnPath, insertDatas, chunk)
              .returning(
                baseModel.model.primaryKeys?.length ? returningObj : '*',
              );
          } else {
            responses = [];
            for (let i = 0; i < insertDatas.length; i += chunk) {
              const slice = insertDatas.slice(i, i + chunk);
              const sql = mssqlBuildBulkInsertWithCapture({
                knex: baseModel.dbDriver,
                tnPath: baseModel.tnPath,
                rows: slice,
                pkCols: baseModel.model.primaryKeys ?? [],
                explicitIdentity: mssqlExplicitIdentity,
              });
              const result: any = await trx.raw(sql);
              const rows: any[] = Array.isArray(result)
                ? result
                : result?.rows ?? result?.recordset ?? [];
              responses.push(...rows);
            }
          }
        } else if (
          raw &&
          baseModel.isMssql &&
          insertDatas.length &&
          mssqlExplicitIdentity
        ) {
          // Raw + MSSQL + explicit identity values (import / duplicate flow
          // with PKs preserved). The standard `batchInsert` below would hit
          // T-SQL error 544 — `Cannot insert explicit value for identity
          // column…` — because the table has an IDENTITY column and we're
          // supplying values for it. Wrap each chunk in
          // `SET IDENTITY_INSERT ON/OFF`, but skip the trigger check and
          // `.returning()` plumbing — raw callers discard the response.
          const chunk = mssqlChunkSize(insertDatas, chunkSize);
          responses = [];
          for (let i = 0; i < insertDatas.length; i += chunk) {
            const slice = insertDatas.slice(i, i + chunk);
            const sql = mssqlBuildBulkInsertWithCapture({
              knex: baseModel.dbDriver,
              tnPath: baseModel.tnPath,
              rows: slice,
              pkCols: baseModel.model.primaryKeys ?? [],
              explicitIdentity: true,
            });
            await trx.raw(sql);
          }
        } else if (
          (!raw || capturePks) &&
          baseModel.isOracle &&
          baseModel.model.primaryKeys?.length
        ) {
          // Oracle RETURNING rejects aliases (ORA-00925) — return the bare
          // pk columns and remap to the title-keyed shape downstream expects.
          const pkCols = baseModel.model.primaryKeys;
          const rows = await trx
            .batchInsert(baseModel.tnPath, insertDatas, chunkSize)
            .returning(pkCols.map((c) => c.column_name));
          responses = (rows ?? []).map((r) =>
            pkCols.reduce((acc, c) => {
              acc[c.title] = coerceOracleReturnedPk(r[c.column_name], c);
              return acc;
            }, {}),
          );
        } else {
          responses =
            (!raw || capturePks || returnPksForSearch) && baseModel.isPg
              ? await trx
                  .batchInsert(baseModel.tnPath, insertDatas, chunkSize)
                  .returning(
                    baseModel.model.primaryKeys?.length ? returningObj : '*',
                  )
              : await trx.batchInsert(baseModel.tnPath, insertDatas, chunkSize);
        }
      }

      if (!foreign_key_checks) {
        if (baseModel.isPg) {
          await trx.raw('set session_replication_role to origin;');
        } else if (baseModel.isMySQL) {
          await trx.raw('SET foreign_key_checks = 1;');
        }
      }

      const postCommitOps: (() => Promise<void>)[] = [];

      // insert nested link data for single record insertion or v3
      if (isSingleRecordInsertion || apiVersion === NcApiVersion.V3) {
        for (let i = 0; i < responses.length; i++) {
          const row = responses[i];
          const rowId = baseModel.extractCompositePK({
            rowId: row[baseModel.model.primaryKey?.title],
            ai: aiPkCol,
            ag: agPkCol,
            insertObj: insertDatas[i],
          });

          await baseModel.runOps(
            (postInsertOpsMap[i] ?? []).map((f) => f(rowId, trx)),
            trx,
          );

          // Bind the pk now (it is only resolvable here) but defer the call
          // until after commit.
          for (const op of postCommitOpsMap[i] ?? []) {
            postCommitOps.push(() => op(rowId));
          }
        }
      }

      await trx.commit();
      // Transaction is finalized; clear the reference so a post-commit
      // failure below can't trigger rollback() on an already-closed trx.
      trx = null;
      // Queued now: the hook readbacks below can fail after the commit. The
      // after hook then only queues these rows.
      const searchMarked = returnPksForSearch
        ? await baseModel.trackSearchIndexInserted(responses)
        : undefined;

      // Safe to run now that the rows are visible to other connections. These
      // only enqueue background jobs, so a failure must not fail the insert.
      for (const op of postCommitOps) {
        try {
          await op();
        } catch (e) {
          logger.error('Failed to dispatch post-commit op', e);
        }
      }

      await broadcastNestedLinkRefRows(nestedLinkEntries);

      await fireLinkHooks?.();

      if (!skip_hooks) {
        try {
          // we will wrap returning primary key values with primary key column name
          // only needed when responses are raw auto-increment IDs (batchInsert path)
          // skip when the one-by-one path already wrapped them via
          // extractCompositePK — taken for the fallback and whenever capturePks
          // forces it (see the insert branch above)
          if (baseModel.isMySQL && !insertOneByOneAsFallback && !capturePks) {
            responses = responses.map((r, idx) => {
              const rowId = baseModel.extractCompositePK({
                rowId: r,
                ai: aiPkCol,
                ag: agPkCol,
                insertObj: insertDatas[idx],
              });
              if (rowId && typeof rowId === 'object') return rowId;
              return { [baseModel.model.primaryKey.column_name]: rowId ?? r };
            });
          }

          if (isSingleRecordInsertion) {
            const insertData = await baseModel.readByPk(responses[0]);
            await baseModel.afterInsert({
              data: insertData,
              insertData: datas?.[0],
              req: cookie,
            });
          } else {
            // composite PKs require the `___`-joined string form (asString=true);
            // the object form stringifies to "[object Object]" in chunkList's join
            await baseModel.dispatchInsertHooks(
              responses.map((d) => baseModel.extractPksValues(d, true)),
              cookie,
            );
          }
        } catch (hookErr: any) {
          // The rows are already durably committed above. On the raw import
          // path a hook/readback failure must not surface as an insert
          // failure: that would mark committed rows failed and drop the whole
          // batch's LTAR links (the caller's onInsertedPks loop is skipped on
          // throw). Log and continue so pk capture / statsUpdate still run.
          // The non-raw HTTP bulk path keeps throwing, preserving its 5xx.
          if (!raw) throw hookErr;
          logger.error(
            `after-insert hooks failed on raw insert for model ${baseModel.model?.id}: ${hookErr?.message}`,
            hookErr?.stack,
          );
        }
      }
      if (searchMarked) baseModel.forgetSearchIndexWritten(searchMarked);

      await baseModel.statsUpdate({
        count: insertDatas.length,
      });

      // Hand back inserted pks in insertion order. `responses` are pk-bearing
      // (PG returning / mysql-sqlite one-by-one) whenever `capturePks` is set.
      // `capturePks` can be set via `raw && !skip_hooks` with no `onInsertedPks`
      // sink supplied, so guard against a missing one.
      if (capturePks && onInsertedPks) {
        onInsertedPks(
          responses.map((r) => baseModel.extractPksValues(r, true)),
        );
      }

      return responses;
    } catch (e: any) {
      await trx?.rollback();
      // Handle unique constraint violations - this will throw if it's a unique constraint error
      await handleUniqueConstraintError({
        error: e,
        baseModel: baseModel,
        insertData: datas?.[0],
      });
      await handleConstraintError({ error: e, baseModel });
      // await baseModel.errorInsertb(e, data, null);
      throw e;
    }
  };
  return {
    single,
    bulk,
  };
};
