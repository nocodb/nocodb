import { Module } from '@nestjs/common';

/* Modules */
import { MulterModule } from '@nestjs/platform-express';
import multer from 'multer';
import { NotFoundHandlerModule } from './not-found-handler.module';
import { MetaDependencyEventHandler } from '~/services/meta-dependency/event-handler.service';
import { ViewsV3Service } from '~/services/v3/views-v3.service';
import { EventEmitterModule } from '~/modules/event-emitter/event-emitter.module';
import { JobsModule } from '~/modules/jobs/jobs.module';

/* Generic */
import { SocketGateway } from '~/gateways/socket.gateway';
import { GlobalGuard } from '~/guards/global/global.guard';
import { InitMetaServiceProvider } from '~/providers/init-meta-service.provider';
import { JwtStrategyProvider } from '~/providers/jwt-strategy.provider';
import { AppHooksListenerService } from '~/services/app-hooks-listener.service';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { HookHandlerService } from '~/services/hook-handler.service';
import { MailService } from '~/services/mail/mail.service';
import { TelemetryService } from '~/services/telemetry.service';
import { JwtStrategy } from '~/strategies/jwt.strategy';
/* User */
import { UsersController } from '~/controllers/users/users.controller';
import { UsersService } from '~/services/users/users.service';

/* Metas */
import {
  NC_ATTACHMENT_FIELD_SIZE,
  NC_MAX_ATTACHMENTS_ALLOWED,
  NC_MULTIPART_FIELD_LIMITS,
  NC_NON_ATTACHMENT_FIELD_SIZE,
} from '~/constants';
import { ApiDocsController } from '~/controllers/api-docs/api-docs.controller';
import { ApiTokensController } from '~/controllers/api-tokens.controller';
import {
  InviteLinksController,
  PublicInviteLinksController,
} from '~/controllers/invite-links/invite-links.controller';
import { AttachmentsSecureController } from '~/controllers/attachments-secure.controller';
import { AttachmentsController } from '~/controllers/attachments.controller';
import { isSecureAttachmentEnabled } from '~/utils/envs';
import { BaseUsersController } from '~/controllers/base-users.controller';
import { BasesController } from '~/controllers/bases.controller';
import { CachesController } from '~/controllers/caches.controller';
import { CalendarsController } from '~/controllers/calendars.controller';
import { ColumnsController } from '~/controllers/columns.controller';
import { CommandPaletteController } from '~/controllers/command-palette.controller';
import { CommentsController } from '~/controllers/comments.controller';
import { ExtensionsController } from '~/controllers/extensions.controller';
import { FiltersController } from '~/controllers/filters.controller';
import { FormColumnsController } from '~/controllers/form-columns.controller';
import { FormsController } from '~/controllers/forms.controller';
import { GalleriesController } from '~/controllers/galleries.controller';
import { GridColumnsController } from '~/controllers/grid-columns.controller';
import { GridsController } from '~/controllers/grids.controller';
import { HooksController } from '~/controllers/hooks.controller';
import { JobsMetaController } from '~/controllers/jobs-meta.controller';
import { KanbansController } from '~/controllers/kanbans.controller';
import { MapsController } from '~/controllers/maps.controller';
import { ModelVisibilitiesController } from '~/controllers/model-visibilities.controller';
import { NotificationsController } from '~/controllers/notifications.controller';
import { OrgLicenseController } from '~/controllers/org-license.controller';
import { OrgTokensController } from '~/controllers/org-tokens.controller';
import { OrgUsersController } from '~/controllers/org-users.controller';
import { PluginsController } from '~/controllers/plugins.controller';
import { PublicMetasController } from '~/controllers/public-metas.controller';
import { AbuseReportsController } from '~/controllers/abuse-reports.controller';
import { SharedBasesController } from '~/controllers/shared-bases.controller';
import { SortsController } from '~/controllers/sorts.controller';
import { SourcesController } from '~/controllers/sources.controller';
import { SyncController } from '~/controllers/sync.controller';
import { TablesController } from '~/controllers/tables.controller';
import { UtilsController } from '~/controllers/utils.controller';
import { AppSiteAssociationController } from '~/controllers/app-site-association.controller';
import { ViewColumnsController } from '~/controllers/view-columns.controller';
import { ViewsController } from '~/controllers/views.controller';
import { MetaService } from '~/meta/meta.service';
import { ApiDocsService } from '~/services/api-docs/api-docs.service';
import { ApiTokensService } from '~/services/api-tokens.service';
import { InviteLinksService } from '~/services/invite-links/invite-links.service';
import { AttachmentsService } from '~/services/attachments.service';
import { AuditsService } from '~/services/audits.service';
import { BaseUsersService } from '~/services/base-users/base-users.service';
import { BasesService } from '~/services/bases.service';
import { CachesService } from '~/services/caches.service';
import { CalendarsService } from '~/services/calendars.service';
import { DataImportService } from '~/services/data-import.service';
import { ColumnsService } from '~/services/columns.service';
import { LinkPlaceholderService } from '~/services/link-placeholder.service';
import { CommandPaletteService } from '~/services/command-palette.service';
import { DuplicateDetectionService } from '~/services/duplicate-detection.service';
import { CommentsService } from '~/services/comments.service';
import { ExtensionsService } from '~/services/extensions.service';
import { FiltersService } from '~/services/filters.service';
import { FormColumnsService } from '~/services/form-columns.service';
import { FormsService } from '~/services/forms.service';
import { GalleriesService } from '~/services/galleries.service';
import { GridColumnsService } from '~/services/grid-columns.service';
import { GridsService } from '~/services/grids.service';
import { HooksService } from '~/services/hooks.service';
import { ButtonsService } from '~/services/buttons.service';
import { JobsMetaService } from '~/services/jobs-meta.service';
import { KanbansService } from '~/services/kanbans.service';
import { MapsService } from '~/services/maps.service';
import { MetaDiffsService } from '~/services/meta-diffs.service';
import { ModelVisibilitiesService } from '~/services/model-visibilities.service';
import { NocoJobsService } from '~/services/noco-jobs.service';
import { NotificationsService } from '~/services/notifications/notifications.service';
import { OrgLicenseService } from '~/services/org-license.service';
import { OrgTokensEeService } from '~/services/org-tokens-ee.service';
import { OrgTokensService } from '~/services/org-tokens.service';
import { OrgUsersService } from '~/services/org-users.service';
import { PluginsService } from '~/services/plugins.service';
import { PublicMetasService } from '~/services/public-metas.service';
import { AbuseReportsService } from '~/services/abuse-reports.service';
import { SharedBasesService } from '~/services/shared-bases.service';
import { SortsService } from '~/services/sorts.service';
import { SourcesService } from '~/services/sources.service';
import { SyncService } from '~/services/sync.service';
import { TablesService } from '~/services/tables.service';
import { SearchIndexService } from '~/services/search-index.service';
import { UtilsService } from '~/services/utils.service';
import { ViewColumnsService } from '~/services/view-columns.service';
import { ViewsService } from '~/services/views.service';
import { McpTokenService } from '~/services/mcp.service';
import { McpService } from '~/mcp/mcp.service';
import { McpController } from '~/mcp/mcp.controller';
import { InternalController } from '~/controllers/internal.controller';
import { WorkspaceUsersController } from '~/controllers/workspace-users.controller';
import { ViewRowColorV3Service } from '~/services/v3/view-row-color-v3.service';
import { DependencyService } from '~/services/dependency.service';

/* Datas */
import { BulkDataAliasController } from '~/controllers/bulk-data-alias.controller';
import { CalendarDatasController } from '~/controllers/calendars-datas.controller';
import { DataAliasNestedController } from '~/controllers/data-alias-nested.controller';
import { DataAliasController } from '~/controllers/data-alias.controller';
import { DataTableController } from '~/controllers/data-table.controller';
import { DatasController } from '~/controllers/datas.controller';
import { IntegrationsController } from '~/controllers/integrations.controller';
import { OldDatasController } from '~/controllers/old-datas/old-datas.controller';
import { OldDatasService } from '~/controllers/old-datas/old-datas.service';
import { PublicDatasController } from '~/controllers/public-datas.controller';
import { BasesV3Controller } from '~/controllers/v3/bases-v3.controller';
import { ColumnsV3Controller } from '~/controllers/v3/columns-v3.controller';
import { Datav3Controller } from '~/controllers/v3/data-v3.controller';
import { FiltersV3Controller } from '~/controllers/v3/filters-v3.controller';
import { SortsV3Controller } from '~/controllers/v3/sorts-v3.controller';
import { TablesV3Controller } from '~/controllers/v3/tables-v3.controller';
import { BulkDataAliasService } from '~/services/bulk-data-alias.service';
import { CalendarDatasService } from '~/services/calendar-datas.service';
import { BaseMembersV3Service } from '~/services/v3/base-members-v3.service';
import { ViewRowColorService } from '~/services/view-row-color.service';
import { DataAliasNestedService } from '~/services/data-alias-nested.service';
import { DataTableService } from '~/services/data-table.service';
import { DatasService } from '~/services/datas.service';
import { ColumnDataBackupHandler } from '~/services/column-data-backup-handler.service';
import { FormulaColumnTypeChanger } from '~/services/formula-column-type-changer.service';
import { IntegrationsService } from '~/services/integrations.service';
import { BaseIntegrationsService } from '~/services/base-integrations.service';
import { PublicDatasExportService } from '~/services/public-datas-export.service';
import { PublicDatasService } from '~/services/public-datas.service';
import { BasesV3Service } from '~/services/v3/bases-v3.service';
import { ColumnsV3Service } from '~/services/v3/columns-v3.service';
import { DataV3Service } from '~/services/v3/data-v3.service';
import { FiltersV3Service } from '~/services/v3/filters-v3.service';
import { SortsV3Service } from '~/services/v3/sorts-v3.service';
import { TablesV3Service } from '~/services/v3/tables-v3.service';
import { ViewRowColorController } from '~/controllers/view-row-color.controller';
import { WorkspaceUsersService } from '~/services/workspace-users.service';
import { AttachmentUrlUploadHandler } from '~/services/emit-handler/attachment-url-upload.handler';

/* ACL */
import { AclMiddleware } from '~/middlewares/extract-ids/extract-ids.middleware';
import { DataAttachmentV3Service } from '~/services/v3/data-attachment-v3.service';
import { OAuthModule } from '~/modules/oauth/oauth.module';
import {
  InternalApiModuleProvider,
  InternalApiModules,
} from '~/controllers/internal/provider';
import {
  MetaDependencyModuleProvider,
  MetaDependencyServices,
} from '~/services/meta-dependency/meta-dependency.provider';
import { TelemetryHandlerService } from '~/services/telemetry-handler.service';

export const nocoModuleMetadata = {
  imports: [
    EventEmitterModule,
    JobsModule,
    MulterModule.register({
      storage: multer.diskStorage({}),
      limits: {
        ...NC_MULTIPART_FIELD_LIMITS,
        fieldSize: NC_NON_ATTACHMENT_FIELD_SIZE,
        fileSize: NC_ATTACHMENT_FIELD_SIZE,
        files: NC_MAX_ATTACHMENTS_ALLOWED,
      },
    }),
    OAuthModule,

    // put it at the bottom most since it's route not found handling
    // resorting to import to be resolved the last
    NotFoundHandlerModule,
  ],
  controllers: [
    ...(process.env.NC_WORKER_CONTAINER !== 'true'
      ? [
          /* Users */
          UsersController,

          /* Metas */
          ApiDocsController,
          ApiTokensController,
          InviteLinksController,
          PublicInviteLinksController,
          ...(isSecureAttachmentEnabled
            ? [AttachmentsSecureController]
            : [AttachmentsController]),
          SourcesController,
          CachesController,
          CalendarsController,
          ColumnsController,
          CommentsController,
          FiltersController,
          FormColumnsController,
          FormsController,
          GalleriesController,
          GridColumnsController,
          GridsController,
          HooksController,
          KanbansController,
          MapsController,
          ModelVisibilitiesController,
          OrgLicenseController,
          OrgTokensController,
          OrgUsersController,
          PluginsController,
          BaseUsersController,
          BasesController,
          PublicMetasController,
          AbuseReportsController,
          ViewsController,
          ViewColumnsController,
          UtilsController,
          AppSiteAssociationController,
          TablesController,
          SyncController,
          SortsController,
          SharedBasesController,
          NotificationsController,
          CommandPaletteController,
          ExtensionsController,
          JobsMetaController,
          IntegrationsController,
          InternalController,
          WorkspaceUsersController,

          // MCP
          McpController,
          ViewRowColorController,

          /* V3 APIs */
          BasesV3Controller,
          TablesV3Controller,
          ColumnsV3Controller,
          SortsV3Controller,
          FiltersV3Controller,
          /* Datas */
          DataTableController,
          DatasController,
          CalendarDatasController,
          BulkDataAliasController,
          DataAliasController,
          DataAliasNestedController,
          OldDatasController,
          PublicDatasController,
          Datav3Controller,
        ]
      : []),
  ],
  providers: [
    /* Generic */
    InitMetaServiceProvider,
    JwtStrategyProvider,
    GlobalGuard,
    SocketGateway,
    AppHooksService,
    AppHooksListenerService,
    TelemetryService,
    TelemetryHandlerService,
    HookHandlerService,
    MailService,

    AclMiddleware,

    /* Users */
    UsersService,

    /* Metas */
    ApiDocsService,
    ApiTokensService,
    InviteLinksService,
    AttachmentsService,
    AuditsService,
    SourcesService,
    CachesService,
    CalendarsService,
    DataImportService,
    ColumnsService,
    LinkPlaceholderService,
    DuplicateDetectionService,
    CommentsService,
    FiltersService,
    FormColumnsService,
    FormsService,
    GalleriesService,
    GridColumnsService,
    GridsService,
    HooksService,
    ButtonsService,
    KanbansService,
    MapsService,
    MetaDiffsService,
    ModelVisibilitiesService,
    OrgLicenseService,
    OrgTokensEeService,
    OrgTokensService,
    OrgUsersService,
    PluginsService,
    BaseUsersService,
    BaseMembersV3Service,
    BasesService,
    PublicMetasService,
    AbuseReportsService,
    ViewsService,
    ViewColumnsService,
    UtilsService,
    TablesService,
    SearchIndexService,
    SyncService,
    SortsService,
    SharedBasesService,
    NotificationsService,
    CommandPaletteService,
    ExtensionsService,
    JobsMetaService,
    IntegrationsService,
    BaseIntegrationsService,
    BasesV3Service,
    TablesV3Service,
    ColumnsV3Service,
    SortsV3Service,
    FiltersV3Service,
    NocoJobsService,
    McpTokenService,
    McpService,
    ViewRowColorService,
    ViewRowColorV3Service,
    ViewsV3Service,
    DependencyService,
    WorkspaceUsersService,

    /* Datas */
    DataTableService,
    DatasService,
    BulkDataAliasService,
    DataAliasNestedService,
    CalendarDatasService,
    OldDatasService,
    PublicDatasService,
    PublicDatasExportService,
    DataV3Service,

    {
      provide: 'IViewsV3Service',
      useClass: ViewsV3Service,
    },
    {
      provide: 'IColumnsV3Service',
      useClass: ColumnsV3Service,
    },
    DataAttachmentV3Service,

    // use custom provider to avoid circular dependency
    {
      provide: 'FormulaColumnTypeChanger',
      useClass: FormulaColumnTypeChanger,
    },
    ColumnDataBackupHandler,

    /* emit handlers */
    AttachmentUrlUploadHandler,

    ...InternalApiModules,
    InternalApiModuleProvider,

    /* Dependency handler */
    MetaDependencyEventHandler,
    ...MetaDependencyServices,
    MetaDependencyModuleProvider,
  ],
  exports: [
    /* Generic */
    AppHooksService,
    TelemetryService,
    HookHandlerService,
    JwtStrategy,

    /* Users */
    UsersService,

    /* Metas */
    MetaService,
    TablesService,
    SearchIndexService,
    ColumnsService,
    LinkPlaceholderService,
    DuplicateDetectionService,
    FiltersService,
    SortsService,
    ViewsService,
    ViewColumnsService,
    GridsService,
    CalendarsService,
    GridColumnsService,
    FormsService,
    FormColumnsService,
    GalleriesService,
    KanbansService,
    MapsService,
    BasesService,
    AttachmentsService,
    BaseUsersService,
    HooksService,
    ButtonsService,
    MetaDiffsService,
    SourcesService,
    UtilsService,
    IntegrationsService,
    NocoJobsService,
    ViewRowColorService,
    ViewRowColorV3Service,
    DependencyService,
    MailService,
    McpService,

    /* Datas */
    DatasService,
    PublicDatasService,
    PublicMetasService,
    BulkDataAliasService,
    DataTableService,
    DataV3Service,
    DataAttachmentV3Service,
    'IViewsV3Service',

    AttachmentUrlUploadHandler,

    ...InternalApiModules,
    MetaDependencyEventHandler,
    ...MetaDependencyServices,
  ],
};

@Module(nocoModuleMetadata)
export class NocoModule {}
