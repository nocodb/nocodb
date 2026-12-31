import { Readable } from 'stream';
import debug from 'debug';
import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import {
  OperationSource,
  parseProp,
  PermissionGrantedType,
  PermissionKey,
  ProjectRoles,
  ViewLockType,
  ViewTypes,
} from 'nocodb-sdk';
import type { FileTransfer } from '~/helpers/exportImportHelpers';
import type { NcContext, NcRequest } from '~/interface/config';
import type { Base, Model, Source } from '~/models';
import { ModelRoleVisibility, Permission } from '~/models';
import { getFilteredAgents } from '~/utils/ssrf';
import { NcError } from '~/helpers/ncError';
import { signAttachmentsForTransfer } from '~/helpers/exportImportHelpers';
import { MigrationFileUploader } from '~/helpers/migrationFileUpload';
import { assertNotLaneInstance } from '~/helpers/environmentGuards';
import { ExportService } from '~/modules/jobs/jobs/export-import/export.service';

export interface SerializeBaseStreamOptions {
  excludeData?: boolean;
  excludeViews?: boolean;
}

/** What a shared-base viewer cannot see, and so a public export leaves out. */
export interface SharedBaseHidden {
  // tables, documents and dashboards
  modelIds: Set<string>;
  // views disabled for the shared base's role
  viewIds: Set<string>;
}

export interface TemplateMetaPackage {
  // the serialized base, ready for the destination to apply
  data: unknown;
  // per table that travels, the fields whose data travels with it
  fieldIdsByModel: Record<string, string[]>;
}

// "<role> & up" grants: a role sees what is granted to it or to a lower role.
const roleRank: Record<string, number> = {
  [ProjectRoles.VIEWER]: 1,
  [ProjectRoles.COMMENTER]: 2,
  [ProjectRoles.EDITOR]: 3,
  [ProjectRoles.CREATOR]: 4,
  [ProjectRoles.OWNER]: 5,
};

const visibilityPermissions: string[] = [
  PermissionKey.TABLE_VISIBILITY,
  PermissionKey.DOCUMENT_VISIBILITY,
  PermissionKey.DASHBOARD_VISIBILITY,
];

const KEEP_ALIVE_MS = 20_000;
// Nothing sent and no file finished for this long: the export is stuck.
const STALLED_MS = 60 * 60_000;

@Injectable()
export class MigrateService {
  private readonly debugLog = debug('nc:jobs:export');
  private readonly logger = new Logger(MigrateService.name);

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
    _param: {
      models: Model[];
      idMap: Map<string, string>;
      fileTransfer?: FileTransfer;
    },
  ): Promise<{
    messages: { type: string; data: any }[];
    warnings: string[];
  }> {
    return { messages: [], warnings: [] };
  }

  /**
   * The template export as a meta package: every base-scoped table the
   * same-instance duplicate copies, filtered for a public template. CE has no
   * package format and returns null, so the ExportService schema is streamed
   * instead; EE builds one for V3 bases.
   */
  protected async serializeTemplateMeta(
    _context: NcContext,
    _param: {
      base: Base;
      source: Source;
      full: boolean;
      excludeViews: boolean;
      hidden: SharedBaseHidden;
      // set when files travel too
      fileTransfer?: FileTransfer;
    },
  ): Promise<TemplateMetaPackage | null> {
    return null;
  }

  // Files in documents and interface pages as signed URLs; CE has neither.
  protected async signFilesForTransfer(
    _context: NcContext,
    param: {
      documents: any[];
      interfaces: any[];
      workflows: any[];
      fileTransfer: FileTransfer;
    },
  ): Promise<{ documents: any[]; interfaces: any[]; workflows: any[] }> {
    return param;
  }

  // Form banners/logos and comment files in the schema, as signed URLs. A file
  // the base doesn't hold is left out.
  private async signSchemaFiles(
    context: NcContext,
    serializedModels: any[],
    fileTransfer: FileTransfer,
  ) {
    for (const { views, comments } of serializedModels) {
      for (const { type, view } of views ?? []) {
        if (type !== ViewTypes.FORM || !view) continue;
        for (const key of ['banner_image_url', 'logo_url']) {
          const image = parseProp(view[key]);
          if (!view[key] || !image || typeof image !== 'object') continue;
          const [signed] = await signAttachmentsForTransfer(
            context,
            [image],
            fileTransfer,
          );
          view[key] = signed ?? null;
        }
      }
      for (const comment of comments ?? []) {
        if (!comment.attachments) continue;
        comment.attachments = await signAttachmentsForTransfer(
          context,
          comment.attachments,
          fileTransfer,
        );
      }
    }
  }

  /**
   * Sidebar folders for the ExportService path — the V3 meta package carries
   * its sections itself. CE has no sections; EE serializes them.
   */
  protected async serializeSections(
    _context: NcContext,
    _param: {
      base: Base;
      source: Source;
      models: Model[];
      idMap: Map<string, string>;
      // left out of the export, so out of the folders too
      hidden?: SharedBaseHidden | null;
      includeAutomations?: boolean;
      excludeScripts?: boolean;
    },
  ): Promise<unknown | null> {
    return null;
  }

  /**
   * Mirror what a shared-base viewer is shown (TablesService
   * `getAccessibleTables` with `isPublicBase`): a table is visible when its
   * visibility grant reaches the share's role and at least one of its views is
   * enabled for that role. Documents and dashboards follow their own
   * visibility grants.
   */
  protected async sharedBaseHidden(
    context: NcContext,
    param: { base: Base; models: Model[] },
  ): Promise<SharedBaseHidden> {
    const role = (param.base.roles as string) || ProjectRoles.VIEWER;
    const rank = roleRank[role] ?? roleRank[ProjectRoles.VIEWER];

    const modelIds = new Set<string>();
    const viewIds = new Set<string>();

    for (const permission of await Permission.list(context, param.base.id)) {
      if (!visibilityPermissions.includes(permission.permission)) continue;
      const reaches =
        permission.granted_type === PermissionGrantedType.ROLE &&
        rank >= (roleRank[permission.granted_role] ?? Infinity);
      if (!reaches) modelIds.add(permission.entity_id);
    }

    for (const visibility of await ModelRoleVisibility.list(
      context,
      param.base.id,
    )) {
      if (visibility.role === role && visibility.disabled) {
        viewIds.add(visibility.fk_view_id);
      }
    }

    for (const model of param.models) {
      const views = await model.getViews();
      // Personal views are only ever shown to their owner.
      for (const view of views) {
        if (view.lock_type === ViewLockType.Personal) viewIds.add(view.id);
      }
      if (!views.some((view) => !viewIds.has(view.id))) {
        modelIds.add(model.id);
      }
    }

    return { modelIds, viewIds };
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
    fileTransfer,
    keepAlive = false,
    excludeSensitive = false,
    ncSiteUrl,
    options,
    onSettled,
  }: {
    context: NcContext;
    base: Base;
    source: Source;
    req: NcRequest;
    // called once the producer has stopped, whether it finished or not
    onSettled?: () => void;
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
    // how files reach the destination; unset leaves stored values as they are
    fileTransfer?: FileTransfer;
    // write a blank line while nothing else is sent, so a proxy between the
    // instances doesn't drop the connection during slow file copies
    keepAlive?: boolean;
    // strip data that doesn't belong in a cross-domain template / would leak the
    // source instance's config: webhooks, comments, permissions, user-email cells.
    // See writeBaseToStream for the rationale per item.
    excludeSensitive?: boolean;
    // this instance's site URL, required to build absolute attachment URLs
    ncSiteUrl?: string;
    options?: SerializeBaseStreamOptions;
  }): Readable {
    let waiters: (() => void)[] = [];
    const wake = () => {
      const pending = waiters;
      waiters = [];
      pending.forEach((resolve) => resolve());
    };

    const stream = new Readable({
      read: wake,
      destroy(err, cb) {
        wake();
        cb(err);
      },
    });

    const pushStream = (data: any) => {
      if (stream.destroyed) return;
      if (data === null) {
        stream.push(null);
        return;
      }
      lastPush = lastProgress = Date.now();
      stream.push(JSON.stringify(data));
    };

    let lastPush = Date.now();
    let lastProgress = lastPush;
    const trackedTransfer: FileTransfer | undefined = fileTransfer && {
      prepare: async (attachment) => {
        try {
          return await fileTransfer.prepare(attachment);
        } finally {
          lastProgress = Date.now();
        }
      },
      warnings: () => fileTransfer.warnings?.() ?? [],
    };
    const heartbeat = keepAlive
      ? setInterval(() => {
          if (stream.destroyed) return;
          const now = Date.now();
          if (now - lastProgress >= STALLED_MS) stream.destroy();
          else if (now - lastPush >= KEEP_ALIVE_MS) stream.push('\n');
        }, KEEP_ALIVE_MS)
      : undefined;

    // Resolves once the reader has room again; rejects after it went away.
    const waitForReader = async () => {
      if (
        !stream.destroyed &&
        stream.readableLength >= stream.readableHighWaterMark
      ) {
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
      if (stream.destroyed) throw new Error('Export aborted by the client');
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
      fileTransfer: trackedTransfer,
      excludeSensitive,
      ncSiteUrl,
      options,
      pushStream,
      waitForReader,
    })
      .catch((e) => {
        if (stream.destroyed) {
          this.debugLog(e);
          return;
        }
        this.logger.error(e?.message, e?.stack);
        // Surface the failure to the consumer so a truncated export is not
        // mistaken for a complete one (the consumer marks the import failed),
        // then terminate the stream. A public export doesn't say why.
        pushStream({
          type: 'error',
          data: {
            message: excludeSensitive
              ? 'Export failed'
              : e?.message || 'Export failed',
          },
        });
        pushStream(null);
      })
      .finally(() => {
        clearInterval(heartbeat);
        onSettled?.();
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
    fileTransfer,
    excludeSensitive,
    ncSiteUrl,
    options,
    pushStream,
    waitForReader,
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
    fileTransfer?: FileTransfer;
    excludeSensitive?: boolean;
    ncSiteUrl?: string;
    options?: SerializeBaseStreamOptions;
    pushStream: (data: any) => void;
    waitForReader: () => Promise<void>;
  }) {
    const sourceModels = (await source.getModels()).filter(
      (m) => m.source_id === source.id && !m.mm && m.type === 'table',
    );

    // A public export carries only what a shared-base viewer can see.
    const hidden = excludeSensitive
      ? await this.sharedBaseHidden(context, { base, models: sourceModels })
      : null;

    // Stop between phases once the client has gone.
    await waitForReader();

    const models = hidden
      ? sourceModels.filter((m) => !hidden.modelIds.has(m.id))
      : sourceModels;

    const templateMeta = hidden
      ? await this.serializeTemplateMeta(context, {
          base,
          source,
          full: includeExtras,
          excludeViews: !!options?.excludeViews,
          hidden,
          fileTransfer,
        })
      : null;

    await waitForReader();

    if (templateMeta) {
      pushStream({
        type: 'base',
        data: { title: base.title, meta: base.meta },
      });
      // The receiver gates on users like for a schema; a template has none.
      pushStream({ type: 'users', data: [] });
      pushStream({ type: 'meta', data: templateMeta.data });

      if (!options?.excludeData) {
        await this.streamModelsData(context, {
          base,
          models: models.filter((m) => templateMeta.fieldIdsByModel[m.id]),
          fieldIdsByModel: templateMeta.fieldIdsByModel,
          ncSiteUrl,
          fileTransfer,
          excludeSensitive,
          pushStream,
          waitForReader,
        });
      }

      pushStream(null);
      return;
    }

    // Worked out once for the whole base: a lookup can reach a hidden table
    // through a visible one.
    let droppedColumnIds: Set<string> | undefined;
    if (hidden?.modelIds.size) {
      for (const model of sourceModels) await model.getColumns();
      droppedColumnIds = this.exportService.columnsDroppedWithModels(
        sourceModels,
        hidden.modelIds,
      );
    }

    const { serializedModels: exportedModels, idMap: exportModelMap } =
      await this.exportService.serializeModels(context, {
        modelIds: models.map((m) => m.id),
        excludeViewIds: hidden ? [...hidden.viewIds] : undefined,
        excludeColumnIds: droppedColumnIds,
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
        includeCommentAttachments: !!fileTransfer,
      });

    await waitForReader();

    if (!exportedModels) {
      NcError.get(context).baseError('Export failed for source ' + source.id);
    }

    if (fileTransfer) {
      await this.signSchemaFiles(context, exportedModels, fileTransfer);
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

    let exportedWorkflows: any[] = includeAutomations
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

    let exportedDocuments: any[] = includeExtras
      ? await this.safeSerialize('documents', () =>
          this.exportService.serializeDocuments(context),
        )
      : [];

    let exportedDashboards: any[] = includeExtras
      ? await this.safeSerialize('dashboards', () =>
          this.exportService.serializeDashboards(
            context,
            { idMap: exportModelMap },
            req,
          ),
        )
      : [];

    if (hidden?.modelIds.size) {
      // A hidden document takes its sub-documents with it.
      const hiddenDocs = new Set(hidden.modelIds);
      let grew = true;
      while (grew) {
        grew = false;
        for (const doc of exportedDocuments) {
          if (!hiddenDocs.has(doc.id) && hiddenDocs.has(doc.parent_id)) {
            hiddenDocs.add(doc.id);
            grew = true;
          }
        }
      }
      exportedDocuments = exportedDocuments.filter(
        (doc) => !hiddenDocs.has(doc.id),
      );

      const hiddenDashboards = new Set(
        [...hidden.modelIds].map((id) => exportModelMap.get(id) ?? id),
      );
      exportedDashboards = exportedDashboards.filter(
        (dashboard) => !hiddenDashboards.has(dashboard.id),
      );
    }

    let exportedInterfaces: any[] = includeInterfaces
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

    if (fileTransfer) {
      ({
        documents: exportedDocuments,
        interfaces: exportedInterfaces,
        workflows: exportedWorkflows,
      } = await this.signFilesForTransfer(context, {
        documents: exportedDocuments,
        interfaces: exportedInterfaces,
        workflows: exportedWorkflows,
        fileTransfer,
      }));
    }

    // After the dashboards: their aliases join the id map there.
    const exportedSections = await this.serializeSections(context, {
      base,
      source,
      models,
      idMap: exportModelMap,
      hidden,
      includeAutomations,
      excludeScripts,
    }).catch((e) => {
      // Folders are layout: a public export without them still installs.
      if (includeUsers) throw e;
      this.debugLog(`sections serialize failed: ${e?.message}`);
      return null;
    });

    await waitForReader();

    const extras = includeMigrationExtras
      ? await this.collectMigrationExtras(context, {
          models,
          idMap: exportModelMap,
          fileTransfer,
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

    // Last of the schema: the folders' members must all exist by now.
    if (exportedSections) {
      pushStream({
        type: 'sections',
        data: exportedSections,
      });
    }

    if (!options?.excludeData) {
      // Rows carry no links into the tables left out.
      let fieldIdsByModel: Record<string, string[]>;
      if (droppedColumnIds) {
        fieldIdsByModel = {};
        for (const model of models) {
          fieldIdsByModel[model.id] = model.columns
            .filter((column) => !droppedColumnIds.has(column.id))
            .map((column) => column.id);
        }
      }

      await this.streamModelsData(context, {
        base,
        models,
        fieldIdsByModel,
        ncSiteUrl,
        fileTransfer,
        excludeSensitive,
        includeSystemFields: includeMigrationExtras,
        pushStream,
        waitForReader,
      });
    }

    const fileWarnings = fileTransfer?.warnings?.() ?? [];
    if (fileWarnings.length) {
      pushStream({ type: 'warnings', data: fileWarnings });
    }

    pushStream(null);
  }

  /**
   * Stream each table's rows and links as `data` / `link` messages. With
   * `fieldIdsByModel`, a table carries only those fields' data — and only the
   * links of those link fields.
   */
  private async streamModelsData(
    context: NcContext,
    {
      base,
      models,
      fieldIdsByModel,
      ncSiteUrl,
      fileTransfer,
      excludeSensitive,
      includeSystemFields,
      pushStream,
      waitForReader,
    }: {
      base: Base;
      models: Model[];
      fieldIdsByModel?: Record<string, string[]>;
      ncSiteUrl?: string;
      fileTransfer?: FileTransfer;
      excludeSensitive?: boolean;
      // rows keep who created and last changed them, and when
      includeSystemFields?: boolean;
      pushStream: (data: any) => void;
      waitForReader: () => Promise<void>;
    },
  ) {
    let error = null;
    const handledLinks = [];

    for (const sourceModel of models) {
      if (error) break;

      await waitForReader();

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
          // a copy: the list is mutated (belongs-to swaps to its foreign key)
          _fieldIds: fieldIdsByModel
            ? [...fieldIdsByModel[sourceModel.id]]
            : undefined,
          // cross-domain export: emit absolute signed attachment URLs
          ncSiteUrl,
          fileTransfer,
          // template hygiene: keep collaborator emails out of User /
          // CreatedBy / LastModifiedBy cell values
          excludeUsers: excludeSensitive,
          includeSystemTimestamps: includeSystemFields,
          includeSystemUsers: includeSystemFields,
          waitForReader,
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

    // A table that failed part-way must not pass for a complete export.
    if (error) throw error;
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

    const targetUrl = `${instanceUrl}/api/v2/meta/duplicate/remote/${secret}`;

    const stream = this.serializeBaseToStream({
      context,
      base,
      source,
      req,
      includeAutomations: true,
      includeInterfaces: true,
      includeMigrationExtras: true,
      fileTransfer: new MigrationFileUploader(`${targetUrl}/files`),
      keepAlive: true,
      ncSiteUrl: req.ncSiteUrl,
    });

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
      // Following redirects keeps a copy of the whole body in memory, and never
      // slows down for the target.
      maxRedirects: 0,
    }).catch((e) => {
      stream.destroy();
      const status = e?.response?.status;
      if (status >= 300 && status < 400) {
        NcError.get(context).badRequest(
          'That link points to an address that redirects somewhere else. Open the other NocoDB at its final address, usually https, and copy the link again.',
        );
      }
      if (e?.response) return e.response;
      this.logger.error(e?.message, e?.stack);
      NcError.get(context).badRequest(
        'The connection to the other NocoDB failed. Check the import there before trying again.',
      );
    });

    return axiosRes?.data;
  }
}
