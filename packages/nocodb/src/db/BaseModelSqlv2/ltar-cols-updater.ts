import {
  isLinksOrLTAR,
  isMMOrMMLike,
  PermissionEntity,
  PermissionKey,
  RelationTypes,
} from 'nocodb-sdk';
import type { Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import type { NcContext, NcRequest } from 'nocodb-sdk';
import type { IBaseModelSqlV2 } from '~/db/IBaseModelSqlV2';
import type { Column, LinkToAnotherRecordColumn } from '~/models';
import type CustomKnex from '~/db/CustomKnex';
import { assertLinkSourceWritable } from '~/helpers/linkSourceHelpers';
import { Profiler } from '~/helpers/profiler';
import { dataWrapper } from '~/helpers/dbHelpers';
import { NcError } from '~/helpers/catchError';
import { LINK_PAYLOAD_LIMIT } from '~/constants';
import { Model } from '~/models';
import { addOrRemoveLinks } from '~/db/BaseModelSqlv2/add-remove-links';
import { assertLinkIdsExist } from '~/db/BaseModelSqlv2/assert-link-ids-exist';

// Link values may be keyed by id (MCP re-keys fields by id). Title and id
// never collide, unlike column_name.
export const getLinkValue = (d: Record<string, any>, col: Column) =>
  col.title in d ? d[col.title] : d[col.id];

export const assertLinkValueWithinLimit = (
  context: NcContext,
  value: unknown,
) => {
  if (Array.isArray(value) && value.length > LINK_PAYLOAD_LIMIT) {
    NcError.get(context).maxPayloadLimitExceeded(LINK_PAYLOAD_LIMIT);
  }
};

export const assertLinkValuesWithinLimit = (
  context: NcContext,
  datas: Record<string, any>[],
  columns: Column[],
) => {
  for (const col of columns) {
    if (!isLinksOrLTAR(col)) continue;
    for (const d of datas) {
      assertLinkValueWithinLimit(context, getLinkValue(d, col));
    }
  }
};

// A has-many / one-to-one target is held by one record at a time, so it cannot
// go to two records in one request (as on EE). Checked on the requested ids, as
// one already linked is dropped from `idsToLink`.
export const assertSingleLinkOwner = (
  context: NcContext,
  linkPlans: { col: Column; rowId: any; requestedIds: any[] }[],
) => {
  const owners = new Map<string, string>();
  for (const { col, rowId, requestedIds } of linkPlans) {
    if (
      ![
        RelationTypes.HAS_MANY,
        RelationTypes.ONE_TO_MANY,
        RelationTypes.ONE_TO_ONE,
      ].includes(col.colOptions.type as RelationTypes)
    )
      continue;
    for (const id of requestedIds) {
      const key = `${col.id}__${id}`;
      const owner = owners.get(key);
      if (owner !== undefined && owner !== String(rowId)) {
        NcError.get(context).invalidRequestBody(
          `Cannot link to same id on same request`,
        );
      }
      owners.set(key, String(rowId));
    }
  }
};

// for v3 bulk update with ltar links
export const LTARColsUpdater = (param: {
  baseModel: IBaseModelSqlV2;
  logger: Logger;
}) => {
  const { baseModel } = param;
  const update = async ({
    datas,
    cookie,
    trx: externalTrx,
  }: {
    datas: any[];
    cookie: NcRequest;
    /**
     * When supplied, link writes join the caller's transaction and the caller
     * owns commit/rollback — used by `bulkUpsert` so field and link writes for
     * one request land atomically.
     */
    trx?: Knex.Transaction;
    /** The caller broadcasts the updated rows itself (EE only). */
    skipSourceBroadcast?: boolean;
  }) => {
    const profiler = Profiler.start(`base-model/updateLTARCols`);

    assertLinkValuesWithinLimit(
      baseModel.context,
      datas,
      baseModel.model.columns,
    );

    // Same guard as the EE updater — EE falls back here for external sources.
    // No-op in CE, where checkPermission is a stub.
    const writtenLinkColIds = baseModel.model.columns
      .filter(
        (col) =>
          isLinksOrLTAR(col) && datas.some((d) => getLinkValue(d, col) != null),
      )
      .map((col) => col.id);

    // One call per column: checkPermission resolves a single grant with `.find()`,
    // so batching ids lets one permissive grant answer for every field.
    for (const colId of writtenLinkColIds) {
      await baseModel.checkPermission({
        entity: PermissionEntity.FIELD,
        entityId: colId,
        permission: PermissionKey.RECORD_FIELD_EDIT,
        user: cookie?.user,
        req: cookie,
      });
    }

    // Read what each row's link set currently is *before* any transaction is
    // open. sqlite's pool is a single connection, and in CE a meta source
    // shares it with `Noco.ncMeta` — so a metadata read issued from inside the
    // transaction (the related view's sorts, on a cache miss) queues behind the
    // transaction that is waiting on it, and the request only ends at the 60s
    // acquire timeout. A caller's trx is already open, so reads go through it:
    // on MSSQL another connection waits on the rows it has written.
    const linkPlans: {
      col: Column;
      rowId: any;
      requestedIds: any[];
      idsToLink: any[];
      idsToUnlink: any[];
    }[] = [];

    const readBaseModel = await Model.getBaseModelSQL(baseModel.context, {
      model: baseModel.model,
      dbDriver: baseModel.dbDriver,
      transaction: externalTrx,
    });

    for (const col of baseModel.model.columns) {
      // skip if not LTAR or Links
      if (!isLinksOrLTAR(col)) continue;
      if (datas.every((d) => getLinkValue(d, col) == null)) continue;

      // Linked records carry the related table's PK, which can be named
      // differently from this table's (`actor_id` / `film_id`)
      const colOptions = await col.getColOptions<LinkToAnotherRecordColumn>();
      const relatedModel = await Model.get(
        colOptions.getRelContext().refContext,
        colOptions.fk_related_model_id,
      );
      await relatedModel.getColumns();
      const relatedPk = (rec: Record<string, any>) =>
        dataWrapper(rec).extractPksValue(relatedModel, true);

      for (const d of datas) {
        const rowId = baseModel.extractPksValues(d, true);
        const value = getLinkValue(d, col);

        // skip if value is not part of the update; `null` is not a link
        // value (only `[]` clears), so it is skipped too — same as EE.
        if (value == null) continue;

        // extract existing link values to current record
        let existingLinks: Record<string, any>[] | Record<string, any> = [];

        profiler.log(`${col.colOptions.type} list start`);
        if (isMMOrMMLike(col)) {
          existingLinks = await readBaseModel.mmList(
            {
              colId: col.id,
              parentId: rowId,
            },
            // diff only needs PKs — read pk + display value, skipping the
            // related table's other (incl. virtual) columns. `selectAllRecords`
            // removes the 25-row cap so every existing link is compared.
            { pkAndPvOnly: true },
            true,
          );
        } else if (col.colOptions.type === RelationTypes.HAS_MANY) {
          existingLinks = await readBaseModel.hmList(
            {
              colId: col.id,
              id: rowId,
            },
            { pkAndPvOnly: true },
            true,
          );
        } else {
          existingLinks = await readBaseModel.btRead(
            {
              colId: col.id,
              id: rowId,
            },
            { pkAndPvOnly: true },
          );
        }
        profiler.log(`${col.colOptions.type} list done`);

        existingLinks = existingLinks || [];

        if (!Array.isArray(existingLinks)) {
          existingLinks = [existingLinks];
        }

        const requestedIds = (Array.isArray(value) ? value : [value]).map(
          relatedPk,
        );
        const idsToLink = [...requestedIds];

        // check for any missing links then unlink
        const idsToUnlink = existingLinks
          .map(relatedPk)
          .filter((existingLinkPk) => {
            const index = idsToLink.findIndex((linkPk) => {
              return existingLinkPk === linkPk;
            });

            // if found remove from both list
            if (index > -1) {
              idsToLink.splice(index, 1);
              return false;
            }

            return true;
          });

        linkPlans.push({ col, rowId, requestedIds, idsToLink, idsToUnlink });
      }
    }

    assertSingleLinkOwner(baseModel.context, linkPlans);

    await assertLinkIdsExist(readBaseModel, linkPlans);

    const ownsTrx = !externalTrx;
    const trx = externalTrx ?? (await baseModel.dbDriver.transaction());

    try {
      // Create a BaseModelSqlv2 instance that uses the transaction for operations
      // while preserving the original dbDriver reference for non-transactional
      // operations. Must be inside the try block so a failure here can't leak
      // the open trx.
      const trxBaseModel = await Model.getBaseModelSQL(baseModel.context, {
        model: baseModel.model,
        transaction: trx,
        dbDriver: baseModel.knex,
      });

      for (const { col, rowId, idsToLink, idsToUnlink } of linkPlans) {
        // check for missing links in new data and unlink them
        if (idsToUnlink?.length) {
          profiler.log(`${col.colOptions.type} removeLinks start`);
          await trxBaseModel.removeLinks({
            colId: col.id,
            childIds: idsToUnlink,
            cookie,
            rowId,
          });
          profiler.log(`${col.colOptions.type} removeLinks done`);
        }

        // check for new data and link them
        if (idsToLink?.length) {
          profiler.log(`${col.colOptions.type} addLinks start`);
          await trxBaseModel.addLinks({
            colId: col.id,
            childIds: idsToLink,
            cookie,
            rowId,
          });
          profiler.log(`${col.colOptions.type} addLinks done`);
        }
      }

      if (ownsTrx) await trx.commit();
    } catch (e) {
      if (ownsTrx) await trx.rollback();
      throw e;
    }
    profiler.end();
  };

  const updateForColumn = async ({
    linkDataPayload,
    col,
    cookie,
  }: {
    linkDataPayload: {
      data: {
        rowId: string;
        links: string[];
      }[];
    };
    col: Column;
    trx: CustomKnex;
    cookie: any;
  }) => {
    // This calls the addOrRemoveLinks helper directly rather than
    // baseModel.addLinks(), so it misses that method's permission check. The v3
    // link endpoints enter here without going through update(), which guards its
    // own batch.
    await baseModel.checkPermission({
      entity: PermissionEntity.FIELD,
      entityId: col.id,
      permission: PermissionKey.RECORD_FIELD_EDIT,
      user: cookie?.user,
      req: cookie,
    });

    await assertLinkSourceWritable(baseModel.context, col);

    for (const each of linkDataPayload.data) {
      await addOrRemoveLinks(baseModel).addLinks({
        cookie,
        childIds: each.links,
        colId: col.id,
        rowId: each.rowId,
      });
    }
  };
  return {
    updateLTARCols: update,
    updateLTARCol: updateForColumn,
  };
};
