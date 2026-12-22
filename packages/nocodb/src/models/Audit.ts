import { type AuditV1OperationTypes } from 'nocodb-sdk';
import type { Knex } from 'knex';
import type { NcContext } from '~/interface/config';
import Noco from '~/Noco';
import { extractProps } from '~/helpers/extractProps';
import { MetaTable, RootScopes } from '~/utils/globals';
import { stringifyMetaProp } from '~/utils/modelUtils';
import { PagedResponseImpl } from '~/helpers/PagedResponse';

/** Asks for history rows with neither a user id nor an email. */
export const RECORD_AUDIT_NO_USER = 'no-actor';

export interface RecordAuditFilter {
  /** Field ids, plus their titles for rows from before ids were recorded. */
  fields?: string[];
  /** User ids or emails. */
  users?: string[];
}

export type RecordAuditPerson = Pick<Audit, 'fk_user_id' | 'user'>;

export interface RecordAuditPeopleParams {
  fk_model_id: string;
  row_id: string;
  since?: string;
}

export default class Audit {
  id?: string;
  user?: string;
  fk_user_id?: string;
  user_agent?: string;
  ip?: string;
  source_id?: string;
  fk_workspace_id?: string;
  fk_org_id?: string;
  base_id?: string;
  fk_model_id?: string;
  row_id?: string;
  op_type?: AuditV1OperationTypes;
  description?: string;
  details?: any;
  version?: number;
  fk_parent_id?: string;

  protected static limit = 25;

  constructor(audit: Partial<Audit>) {
    Object.assign(this, audit);
  }

  public static async get(auditId: string, ncAudit = Noco.ncAudit) {
    const audit = await ncAudit.metaGet2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.AUDIT,
      auditId,
    );
    return audit && new Audit(audit);
  }

  // Will only await for Audit insertion if `forceAwait` is true, which will be true in test environment by default
  public static async insert(
    audit: Partial<Audit> | Partial<Audit>[],
    ncAudit = Noco.ncAudit,
    {
      forceAwait,
      catchException = false,
    }: { forceAwait: boolean; catchException?: boolean } = {
      forceAwait: process.env['TEST'] === 'true',
    },
  ) {
    try {
      if (process.env.NC_DISABLE_AUDIT === 'true') {
        return;
      }
      const propsToExtract = [
        'id',
        'user',
        'ip',
        'source_id',
        'fk_workspace_id',
        'fk_org_id',
        'base_id',
        'row_id',
        'fk_model_id',
        'op_type',
        'op_sub_type',
        'description',
        'details',
        'user_agent',
        'version',
        'fk_user_id',
        'fk_ref_id',
        'fk_parent_id',
      ];

      const insertAudit = async () => {
        if (Array.isArray(audit)) {
          const insertObjs = audit
            .filter((k) => k)
            .map((a) => ({
              ...extractProps(a, propsToExtract),
              details: stringifyMetaProp(a, 'details'),
            }));

          return await ncAudit.bulkMetaInsert(
            RootScopes.ROOT,
            RootScopes.ROOT,
            MetaTable.AUDIT,
            insertObjs,
          );
        } else {
          const insertObj = extractProps(audit, propsToExtract);

          return await ncAudit.metaInsert2(
            RootScopes.ROOT,
            RootScopes.ROOT,
            MetaTable.AUDIT,
            { ...insertObj, details: stringifyMetaProp(insertObj, 'details') },
          );
        }
      };

      if (forceAwait) {
        return await insertAudit();
      } else {
        insertAudit().catch((e) => {
          console.error('Error inserting audit', e);
        });
        return;
      }
    } catch (e) {
      if (!catchException) {
        console.error('Error inserting audit', e);
      } else {
        throw e;
      }
    }
  }

  /** Narrows a record's history: any of the fields, by any of the users. */
  protected static applyRecordAuditFilter(
    query: Knex.QueryBuilder,
    { fields, users }: RecordAuditFilter,
  ) {
    if (fields?.length) {
      const find =
        Noco.ncAudit.knex.client.config.client === 'pg' ? 'strpos' : 'instr';
      // Details are JSON text; an update-all names unchanged fields too.
      query.where((qb) => {
        for (const field of fields) {
          qb.orWhereRaw(`${find}(details, ?) > 0`, [JSON.stringify(field)]);
        }
      });
    }

    if (users?.length) {
      query.where((qb) => {
        qb.whereIn('fk_user_id', users).orWhereIn('user', users);
        if (users.includes(RECORD_AUDIT_NO_USER)) {
          qb.orWhere((none) => none.whereNull('fk_user_id').whereNull('user'));
        }
      });
    }
  }

  /** Everyone in a record's history, latest change first. */
  public static async recordAuditPeople(
    context: NcContext,
    { fk_model_id, row_id, since }: RecordAuditPeopleParams,
  ): Promise<RecordAuditPerson[]> {
    if (!context.base_id || !fk_model_id || !row_id) return [];

    const query = Noco.ncAudit
      .knex(MetaTable.AUDIT)
      .select('fk_user_id', 'user')
      .where('base_id', context.base_id)
      .where('fk_model_id', fk_model_id)
      .where('row_id', row_id)
      .groupBy('fk_user_id', 'user')
      .orderByRaw('max(created_at) desc');

    if (context.workspace_id) {
      query.where('fk_workspace_id', context.workspace_id);
    }

    if (since) {
      query.where('created_at', '>=', since);
    }

    return await query;
  }

  public static async recordAuditList(
    context: NcContext,
    {
      fk_model_id,
      row_id,
      cursor,
      fields,
      users,
    }: {
      fk_model_id: string;
      row_id: string;
      cursor?: string;
    } & RecordAuditFilter,
  ): Promise<PagedResponseImpl<Audit>> {
    if (!context.base_id || !fk_model_id || !row_id) {
      return new PagedResponseImpl([], {}, { pageInfo: { isLastPage: true } });
    }

    const [id, _created_at] = cursor?.split('|') ?? [];

    const query = Noco.ncAudit.knex(MetaTable.AUDIT);

    if (context.workspace_id) {
      query.where('fk_workspace_id', context.workspace_id);
    }

    query
      .where('base_id', context.base_id)
      .where('fk_model_id', fk_model_id)
      .where('row_id', row_id)
      .orderBy('id', 'desc');

    this.applyRecordAuditFilter(query, { fields, users });

    if (id) {
      query.where('id', '<', id);
    }

    query.limit(this.limit + 1);

    const audits = await query;

    if (audits.length > this.limit) {
      audits.pop();
      return new PagedResponseImpl(
        audits,
        {},
        { pageInfo: { isLastPage: false } },
      );
    }

    return new PagedResponseImpl(
      audits,
      {},
      { pageInfo: { isLastPage: true } },
    );
  }

  // TODO: remove this - it is deprecated and only used on unit tests
  static async baseAuditList(
    context: NcContext,
    {
      page = 1,
      user,
      type,
      startDate,
      endDate,
      orderBy,
    }: {
      page?: number;
      user?: string;
      type?: string[];
      startDate?: string;
      endDate?: string;
      orderBy?: {
        created_at?: 'asc' | 'desc';
      };
    },
  ) {
    const offset = (Math.max(1, page ?? 1) - 1) * this.limit;

    if (!context.base_id) {
      console.error('Invalid context for baseAuditList', context);
      return [];
    }

    if (orderBy?.created_at) {
      orderBy.created_at = orderBy.created_at === 'asc' ? 'asc' : 'desc';
    }

    return await Noco.ncAudit.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.AUDIT,
      {
        limit: this.limit,
        offset,
        orderBy: {
          ...(orderBy?.created_at
            ? { id: orderBy?.created_at }
            : { id: 'desc' }),
        },
        xcCondition: {
          _and: [
            ...(context.workspace_id
              ? [{ fk_workspace_id: { eq: context.workspace_id } }]
              : []),
            { base_id: { eq: context.base_id } },
            { version: { eq: 1 } },
            ...(user ? [{ user: { eq: user } }] : []),
            ...(startDate ? [{ created_at: { ge: startDate } }] : []),
            ...(endDate ? [{ created_at: { le: endDate } }] : []),
            ...(type ? [{ op_type: { in: type } }] : []),
          ],
        },
      },
    );
  }
}
