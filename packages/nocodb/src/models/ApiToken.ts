import { customAlphabet } from 'nanoid';
import type { ApiTokenType } from 'nocodb-sdk';
import {
  CacheDelDirection,
  CacheGetType,
  CacheScope,
  MetaTable,
  RootScopes,
} from '~/utils/globals';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import { NcError } from '~/helpers/catchError';
import {
  hashStoredToken,
  storedTokenCandidates,
} from '~/helpers/storedTokenHash';

const generateToken = customAlphabet(
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  40,
);

export default class ApiToken implements ApiTokenType {
  id?: string;
  fk_workspace_id?: string;
  base_id?: string;
  fk_user_id?: string;
  fk_sso_client_id?: string;
  description?: string;
  permissions?: string;
  token?: string;
  expiry?: string;
  enabled?: boolean;
  // JSON-encoded array of IPv4/IPv6 addresses and CIDR ranges. Null/empty =
  // unrestricted. Enforced in the EE authtoken strategy.
  ip_allowlist?: string | null;

  constructor(audit: Partial<ApiToken | ApiTokenType>) {
    Object.assign(this, audit);
  }

  // Legacy token path: stores a digest in `token` (never the clear value) and
  // returns the clear token once, here. `token_hash` stays null: it marks a
  // fine-grained token.
  public static async insert(
    apiToken: Partial<ApiToken>,
    ncMeta = Noco.ncMeta,
  ) {
    const token = generateToken();
    const storedToken = hashStoredToken(token);
    await ncMeta.metaInsert2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.API_TOKENS,
      {
        description: apiToken.description,
        token: storedToken,
        fk_user_id: apiToken.fk_user_id,
        fk_sso_client_id: apiToken.fk_sso_client_id ?? null,
        // Persist the base scope when the token is minted through a
        // base-scoped endpoint. `null` means account-wide (the account-level
        // /api/v1/tokens endpoint), which keeps existing tokens working.
        base_id: apiToken.base_id ?? null,
      },
      true,
    );
    return this.getByToken(token).then(async (apiToken) => {
      await NocoCache.appendToList(
        'root',
        CacheScope.API_TOKEN,
        [],
        `${CacheScope.API_TOKEN}:${storedToken}`,
      );
      // Shown once; the stored value is the digest.
      if (apiToken) apiToken.token = token;
      return apiToken;
    });
  }

  // Columns returned by list endpoints — intentionally excludes the raw
  // `token` secret. The full token is only ever returned at creation time.
  private static readonly LIST_FIELDS = [
    'id',
    'description',
    'fk_user_id',
    'fk_sso_client_id',
    'base_id',
    'token_prefix',
    'expiry',
    'enabled',
    'ip_allowlist',
    'last_used_at',
    'created_at',
    'updated_at',
  ];

  static async list(userId: string, ncMeta = Noco.ncMeta) {
    const tokens = await ncMeta.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.API_TOKENS,
      {
        condition: { fk_user_id: userId },
        fields: this.LIST_FIELDS,
      },
    );
    return tokens?.map((t) => this.castType(t));
  }

  static async listForNonSsoUser(userId: string, ncMeta = Noco.ncMeta) {
    const tokens = await ncMeta.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.API_TOKENS,
      {
        condition: {
          fk_user_id: userId,
          fk_sso_client_id: null,
        },
        fields: this.LIST_FIELDS,
      },
    );
    return tokens?.map((t) => this.castType(t));
  }

  static async delete(tokenId: string, ncMeta = Noco.ncMeta) {
    const tokenData = await this.get(tokenId, ncMeta);
    await NocoCache.deepDel(
      'root',
      `${CacheScope.API_TOKEN}:${tokenData.id}`,
      CacheDelDirection.CHILD_TO_PARENT,
    );
    await NocoCache.del('root', `${CacheScope.API_TOKEN}:${tokenData.token}`);
    return await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.API_TOKENS,
      tokenId,
    );
  }

  static async deleteByUser(userId: string, ncMeta = Noco.ncMeta) {
    const tokens = await this.list(userId, ncMeta);
    for (const token of tokens) {
      await this.delete(token.id, ncMeta);
    }
  }

  // Remove tokens confined to a base (base_id set at creation) so a hard-deleted
  // base leaves no token pointing at it.
  static async deleteByBaseId(baseId: string, ncMeta = Noco.ncMeta) {
    const tokens = await ncMeta.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.API_TOKENS,
      {
        condition: { base_id: baseId },
      },
    );
    for (const token of tokens) {
      await this.delete(token.id, ncMeta);
    }
  }

  // Cached under the stored digest, which is also what `delete` clears.
  static async getByToken(token, ncMeta = Noco.ncMeta) {
    const [stored, clear] = storedTokenCandidates(token);
    if (!stored) return null;

    const key = `${CacheScope.API_TOKEN}:${stored}`;
    let data = await NocoCache.get('root', key, CacheGetType.TYPE_OBJECT);
    if (!data) {
      data = await ncMeta.metaGet(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.API_TOKENS,
        { token: stored },
      );
      // Issued in clear and not yet hashed by nc_job_025: hash it now.
      if (!data && clear) {
        data = await ncMeta.metaGet(
          RootScopes.ROOT,
          RootScopes.ROOT,
          MetaTable.API_TOKENS,
          { token: clear },
        );
        if (data) {
          await ncMeta.metaUpdate(
            RootScopes.ROOT,
            RootScopes.ROOT,
            MetaTable.API_TOKENS,
            { token: stored },
            { id: data.id, token: clear },
          );
          await NocoCache.del('root', `${CacheScope.API_TOKEN}:${clear}`);
          data = { ...data, token: stored };
        }
      }
      if (data) await NocoCache.set('root', key, data);
    }
    return data && this.castType(data);
  }

  public static async count(
    {
      fk_user_id,
      includeUnmappedToken = false,
      ssoClientId,
    }: {
      fk_user_id?: string;
      includeUnmappedToken?: boolean;
      ssoClientId?: string;
    } = {},
    ncMeta = Noco.ncMeta,
  ): Promise<number> {
    const qb = ncMeta.knex(MetaTable.API_TOKENS);

    if (fk_user_id) {
      qb.where(`${MetaTable.API_TOKENS}.fk_user_id`, fk_user_id);
    }

    // SSO filtering logic - if no ssoClientId, user is non-SSO and should only see non-SSO tokens
    if (!ssoClientId) {
      qb.whereNull(`${MetaTable.API_TOKENS}.fk_sso_client_id`);
    }
    // If ssoClientId exists, user logged via SSO and sees all tokens (no additional filtering)

    if (includeUnmappedToken) {
      qb.orWhereNull(`${MetaTable.API_TOKENS}.fk_user_id`);
    }

    return (await qb.count('id', { as: 'count' }).first())?.count ?? 0;
  }

  public static async listWithCreatedBy(
    {
      limit = 10,
      offset = 0,
      fk_user_id,
      includeUnmappedToken = false,
      ssoClientId,
      tokenIds,
    }: {
      limit: number;
      offset: number;
      fk_user_id?: string;
      includeUnmappedToken: boolean;
      ssoClientId?: string;
      tokenIds?: string[];
    },
    ncMeta = Noco.ncMeta,
  ) {
    const queryBuilder = ncMeta
      .knex(MetaTable.API_TOKENS)
      .offset(offset)
      .limit(limit)
      .select(
        `${MetaTable.API_TOKENS}.id`,
        `${MetaTable.API_TOKENS}.description`,
        `${MetaTable.API_TOKENS}.fk_user_id`,
        `${MetaTable.API_TOKENS}.fk_sso_client_id`,
        `${MetaTable.API_TOKENS}.base_id`,
        `${MetaTable.API_TOKENS}.created_at`,
        `${MetaTable.API_TOKENS}.updated_at`,
        `${MetaTable.API_TOKENS}.token_prefix`,
        `${MetaTable.API_TOKENS}.expiry`,
        `${MetaTable.API_TOKENS}.enabled`,
        `${MetaTable.API_TOKENS}.ip_allowlist`,
        `${MetaTable.API_TOKENS}.last_used_at`,
      )
      .select(
        ncMeta
          .knex(MetaTable.USERS)
          .select('email')
          .whereRaw(
            `${MetaTable.USERS}.id = ${MetaTable.API_TOKENS}.fk_user_id`,
          )
          .as('created_by'),
      );

    if (tokenIds) {
      queryBuilder.whereIn(`${MetaTable.API_TOKENS}.id`, tokenIds);
    }

    if (fk_user_id) {
      queryBuilder.where(`${MetaTable.API_TOKENS}.fk_user_id`, fk_user_id);
    }

    // SSO filtering logic - if no ssoClientId, user is non-SSO and should only see non-SSO tokens
    if (!ssoClientId) {
      queryBuilder.whereNull(`${MetaTable.API_TOKENS}.fk_sso_client_id`);
    }
    // If ssoClientId exists, user logged via SSO and sees all tokens (no additional filtering)

    if (includeUnmappedToken) {
      queryBuilder.orWhereNull(`${MetaTable.API_TOKENS}.fk_user_id`);
    }

    queryBuilder.orderBy(`${MetaTable.API_TOKENS}.created_at`, 'desc');

    return queryBuilder;
  }

  static async get(tokenId: string, ncMeta = Noco.ncMeta) {
    return await ncMeta.metaGet(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.API_TOKENS,
      tokenId,
    );
  }

  public static async clearSsoAssociation(
    ssoClientId: string,
    ncMeta = Noco.ncMeta,
  ) {
    if (!ssoClientId) {
      NcError.badRequest('SSO client ID is required');
    }

    const tokens = await ncMeta.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.API_TOKENS,
      {
        condition: { fk_sso_client_id: ssoClientId },
      },
    );

    for (const token of tokens) {
      // Update database to remove SSO association
      await ncMeta.metaUpdate(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.API_TOKENS,
        { fk_sso_client_id: null },
        token.id,
      );

      // Clear cache
      await NocoCache.deepDel(
        'root',
        `${CacheScope.API_TOKEN}:${token.id}`,
        CacheDelDirection.CHILD_TO_PARENT,
      );
      await NocoCache.del('root', `${CacheScope.API_TOKEN}:${token.token}`);
    }

    return tokens?.length || 0;
  }

  async getExtraForUserPayload(
    _ncMeta = Noco.ncMeta,
  ): Promise<void | Record<string, any>> {
    return; // Placeholder for future implementation
  }

  public static castType(apiToken: ApiToken): ApiToken {
    return apiToken && new ApiToken(apiToken);
  }
}
