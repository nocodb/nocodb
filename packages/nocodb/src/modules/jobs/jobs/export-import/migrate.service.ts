import { Readable } from 'stream';
import debug from 'debug';
import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { OperationSource } from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import type { Base, Model, Source } from '~/models';
import { getFilteredAgents } from '~/utils/ssrf';
import { NcError } from '~/helpers/ncError';
import { assertNotLaneInstance } from '~/helpers/environmentGuards';
import { ExportService } from '~/modules/jobs/jobs/export-import/export.service';

export interface SerializeBaseStreamOptions {
  excludeData?: boolean;
  excludeViews?: boolean;
}

@Injectable()
export class MigrateService {
  private readonly debugLog = debug('nc:jobs:export');

  constructor(private readonly exportService: ExportService) {}

  // Best-effort serialization for optional "extras" (documents/dashboards/
  // workflows/scripts). A public export has no authenticated user, so some of
  // these can fail (e.g. dashboard widget handlers); skip-with-log rather than
  // truncate the whole base export.
  private async safeSerialize<T>(
    label: string,
    fn: () => Promise<T[]>,
    bestEffort = true,
  ): Promise<T[]> {
    if (!bestEffort) return (await fn()) ?? [];
    try {
      return (await fn()) ?? [];
    } catch (e) {
      this.debugLog(`extras serialize failed (${label}): ${e?.message}`);
      return [];
    }
  }

  /**
   * Base configuration that none of the fixed steps below carry: extra typed
   * messages to stream, plus human-readable notes replayed into the target's
   * import log.
   *
   * CE has nothing to add. EE overrides this — see the RLS handling there.
   */
  protected async collectMigrationExtras(
    _context: NcContext,
    _param: { models: Model[]; idMap: Map<string, string> },
  ): Promise<{
    messages: { type: string; data: any }[];
    warnings: string[];
  }> {
    return { messages: [], warnings: [] };
  }

  /**
   * Serialize a base into the newline-delimited JSON stream understood by the
   * remote-import pipeline (`RemoteImportHandler`). Used by both the push-based
   * `migrateBase` (OSS→cloud migrate) and the pull-based public shared-base
   * export endpoint (cross-domain template install).
   *
   * The stream emits typed messages in order: `base`, `users`, `schema`,
   * optionally `warnings` + migration extras, `scripts`/`documents`/
   * `dashboards`/`workflows`/`interfaces`, then per-model `data`/`link` chunks,
   * terminated by `null`. The receiver only starts importing data once BOTH the
   * schema and users messages have been processed, so a `users` message is
   * always emitted (empty array when `includeUsers` is false).
   */
  serializeBaseToStream({
    context,
    base,
    source,
    req,
    includeUsers = true,
    includeExtras = true,
    includeAutomations = false,
    excludeScripts = false,
    includeInterfaces = false,
    includeMigrationExtras = false,
    rehostAttachments = false,
    excludeSensitive = false,
    ncSiteUrl,
    options,
  }: {
    context: NcContext;
    base: Base;
    source: Source;
    req: NcRequest;
    // include the workspace user list (skip for public exports to avoid leaking emails)
    includeUsers?: boolean;
    // include documents/dashboards (skip for public exports — they need an auth context)
    includeExtras?: boolean;
    // include workflows/scripts (opt-in; migrate and the full template export)
    includeAutomations?: boolean;
    // drop scripts from the automations (public export: script source can hold keys)
    excludeScripts?: boolean;
    // include interfaces (page-rule subjects resolve by email when includeUsers)
    includeInterfaces?: boolean;
    // include `collectMigrationExtras` output (EE: RLS policies with subject emails)
    includeMigrationExtras?: boolean;
    // emit absolute signed attachment URLs so a cross-domain destination can re-host
    rehostAttachments?: boolean;
    // strip data that doesn't belong in a cross-domain template / would leak the
    // source instance's config: webhooks, comments, permissions, user-email cells.
    // See writeBaseToStream for the rationale per item.
    excludeSensitive?: boolean;
    // this instance's site URL, required to build absolute attachment URLs
    ncSiteUrl?: string;
    options?: SerializeBaseStreamOptions;
  }): Readable {
    const stream = new Readable({
      read() {},
    });

    const pushStream = (data: any) => {
      if (data === null) {
        stream.push(null);
        return;
      }
      stream.push(JSON.stringify(data));
    };

    // Produce the stream asynchronously; consumers attach a reader (axios body
    // or HTTP response) and drain it as messages are pushed.
    this.writeBaseToStream({
      context,
      base,
      source,
      req,
      includeUsers,
      includeExtras,
      includeAutomations,
      excludeScripts,
      includeInterfaces,
      includeMigrationExtras,
      rehostAttachments,
      excludeSensitive,
      ncSiteUrl,
      options,
      pushStream,
    }).catch((e) => {
      this.debugLog(e);
      // Surface the failure to the consumer so a truncated export is not
      // mistaken for a complete one (the consumer marks the import failed),
      // then terminate the stream.
      pushStream({
        type: 'error',
        data: { message: e?.message || 'Export failed' },
      });
      pushStream(null);
    });

    return stream;
  }

  private async writeBaseToStream({
    context,
    base,
    source,
    req,
    includeUsers,
    includeExtras,
    includeAutomations,
    excludeScripts,
    includeInterfaces,
    includeMigrationExtras,
    rehostAttachments,
    excludeSensitive,
    ncSiteUrl,
    options,
    pushStream,
  }: {
    context: NcContext;
    base: Base;
    source: Source;
    req: NcRequest;
    includeUsers: boolean;
    includeExtras: boolean;
    includeAutomations: boolean;
    excludeScripts: boolean;
    includeInterfaces: boolean;
    includeMigrationExtras: boolean;
    rehostAttachments?: boolean;
    excludeSensitive?: boolean;
    ncSiteUrl?: string;
    options?: SerializeBaseStreamOptions;
    pushStream: (data: any) => void;
  }) {
    const models = (await source.getModels()).filter(
      (m) => m.source_id === source.id && !m.mm && m.type === 'table',
    );

    const { serializedModels: exportedModels, idMap: exportModelMap } =
      await this.exportService.serializeModels(context, {
        modelIds: models.map((m) => m.id),
        // When the user list travels, the target is a different instance, so
        // permission subjects have to resolve by email there — their user ids
        // mean nothing. Public exports carry no users, so no emails either.
        includeSubjectEmails: includeUsers,
        compatibilityMode: source.type !== 'pg',
        excludeViews: options?.excludeViews,
        excludeData: options?.excludeData,
        // Cross-domain template hygiene: these don't belong in a base copied to
        // a different instance and would leak the source's config —
        //  • hooks/webhooks: carry the author's notification URLs/secrets/payloads,
        //    are useless on the destination, and workflows don't depend on them
        //    (a workflow's webhook trigger lives in its own node graph). A Button's
        //    fk_webhook_id simply resolves to none on import.
        //  • comments: contain discussion text + author emails.
        //  • permissions: table/field grants reference the source's users/roles.
        excludeHooks: excludeSensitive,
        excludeComments: excludeSensitive,
        excludePermissions: excludeSensitive,
      });

    if (!exportedModels) {
      NcError.get(context).baseError('Export failed for source ' + source.id);
    }

    const exportedUsers = includeUsers
      ? await this.exportService.serializeUsers(context, {
          baseId: base.id,
        })
      : [];

    const exportedScripts =
      includeAutomations && !excludeScripts
        ? await this.safeSerialize(
            'scripts',
            () => this.exportService.serializeScripts(context),
            // migrate (authenticated, includeUsers) must fail loudly, as on develop
            !includeUsers,
          )
        : [];

    const exportedWorkflows = includeAutomations
      ? await this.safeSerialize(
          'workflows',
          () =>
            this.exportService.serializeWorkflows(
              context,
              { idMap: exportModelMap },
              req,
            ),
          !includeUsers,
        )
      : [];

    const exportedDocuments = includeExtras
      ? await this.safeSerialize('documents', () =>
          this.exportService.serializeDocuments(context),
        )
      : [];

    const exportedDashboards = includeExtras
      ? await this.safeSerialize('dashboards', () =>
          this.exportService.serializeDashboards(
            context,
            { idMap: exportModelMap },
            req,
          ),
        )
      : [];

    const exportedInterfaces = includeInterfaces
      ? await this.safeSerialize(
          'interfaces',
          () =>
            this.exportService.serializeInterfaces(context, {
              idMap: exportModelMap,
              req,
              includeSubjectEmails: includeUsers,
              // page rules name the source's users/roles, like permissions
              excludePermissions: excludeSensitive,
            }),
          !includeUsers,
        )
      : [];

    const extras = includeMigrationExtras
      ? await this.collectMigrationExtras(context, {
          models,
          idMap: exportModelMap,
        })
      : { messages: [], warnings: [] };

    pushStream({
      type: 'base',
      data: {
        title: base.title,
        meta: base.meta,
      },
    });

    pushStream({
      type: 'users',
      data: exportedUsers,
    });

    pushStream({
      type: 'schema',
      data: exportedModels,
    });

    // Pushed straight after the schema: the notes reach the receiver's log while
    // the import is still starting, and the extra messages queue behind the
    // schema import that their ids resolve against.
    if (extras.warnings.length) {
      pushStream({
        type: 'warnings',
        data: extras.warnings,
      });
    }

    for (const message of extras.messages) {
      pushStream(message);
    }

    // Ordering below mirrors duplicate.processor: scripts → documents →
    // dashboards → workflows → interfaces. Dashboards and workflows resolve
    // aliases through the id map, and interface page configs reference models,
    // columns and views, so interfaces stay last.
    if (exportedScripts?.length) {
      pushStream({
        type: 'scripts',
        data: exportedScripts,
      });
    }

    if (exportedDocuments?.length) {
      pushStream({
        type: 'documents',
        data: exportedDocuments,
      });
    }

    if (exportedDashboards?.length) {
      pushStream({
        type: 'dashboards',
        data: exportedDashboards,
      });
    }

    if (exportedWorkflows?.length) {
      pushStream({
        type: 'workflows',
        data: exportedWorkflows,
      });
    }

    if (exportedInterfaces?.length) {
      pushStream({
        type: 'interfaces',
        data: exportedInterfaces,
      });
    }

    if (!options?.excludeData) {
      let error = null;
      const handledLinks = [];

      for (const sourceModel of models) {
        if (error) break;

        const dataStream = new Readable({
          read() {},
        });

        const linkStream = new Readable({
          read() {},
        });

        this.exportService
          .streamModelDataAsCsv(context, {
            dataStream,
            linkStream,
            baseId: base.id,
            modelId: sourceModel.id,
            handledMmList: handledLinks,
            // cross-domain export: emit absolute signed attachment URLs
            ncSiteUrl,
            signAttachmentUrls: rehostAttachments,
            // template hygiene: keep collaborator emails out of User /
            // CreatedBy / LastModifiedBy cell values
            excludeUsers: excludeSensitive,
          })
          .catch((e) => {
            this.debugLog(e);
            dataStream.push(null);
            linkStream.push(null);
            error = e;
          });

        const dataStreamPromise = new Promise((resolve, reject) => {
          dataStream.on('data', (data) => {
            pushStream({
              type: 'data',
              modelId: sourceModel.id,
              data,
            });
          });

          dataStream.on('end', () => {
            pushStream({
              type: 'data',
              modelId: sourceModel.id,
              data: null,
            });
            resolve(null);
          });

          dataStream.on('error', (e) => {
            reject(e);
          });
        });

        const linkStreamPromise = new Promise((resolve, reject) => {
          linkStream.on('data', (data) => {
            pushStream({
              type: 'link',
              modelId: sourceModel.id,
              data,
            });
          });

          linkStream.on('end', () => {
            pushStream({
              type: 'link',
              modelId: sourceModel.id,
              data: null,
            });
            resolve(null);
          });

          linkStream.on('error', (e) => {
            reject(e);
          });
        });

        await Promise.all([dataStreamPromise, linkStreamPromise]);
      }
    }

    pushStream(null);
  }

  async migrateBase({
    context,
    base,
    source,
    secret,
    instanceUrl,
    req,
  }: {
    context: NcContext;
    base: Base;
    source: Source;
    secret: string;
    instanceUrl: string;
    req: NcRequest;
  }) {
    await assertNotLaneInstance(
      context,
      'Migrating a base is not allowed from an environment instance. Run the migration on the production base.',
    );

    if (!base) {
      NcError.get(context).baseNotFound('Base not found!');
    }

    if (!source) {
      NcError.get(context).sourceNotFound('Source not found!');
    }

    const stream = this.serializeBaseToStream({
      context,
      base,
      source,
      req,
      includeAutomations: true,
      includeInterfaces: true,
      includeMigrationExtras: true,
    });

    const targetUrl = `${instanceUrl}/api/v2/meta/duplicate/remote/${secret}`;

    const axiosRes = await axios({
      method: 'post',
      url: targetUrl,
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      ...getFilteredAgents({
        url: targetUrl,
        source: OperationSource.MIGRATION,
      }),
      data: stream,
      maxBodyLength: Infinity,
    }).catch((e) => e);

    return axiosRes?.response?.data || axiosRes?.data;
  }
}
