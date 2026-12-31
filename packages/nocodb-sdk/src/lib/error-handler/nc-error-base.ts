import { BaseType, SourceType } from '../Api';
import {
  BadRequestV2,
  MetaError,
  NcErrorArgs,
  NotAllowed,
  NotFound,
  OptionsNotExistsError,
  SsoError,
  TestConnectionError,
  UnprocessableEntity,
} from '../error/nc-base.error';
import {
  CreditsExhaustedDetailsType,
  LicenseInactiveReason,
  NcErrorType,
  PlanLimitExceededDetailsType,
} from '../globals';
import {
  HigherPlan,
  PlanFeatureAddonMessages,
  PlanFeatureTypes,
  PlanFeatureUpgradeMessages,
} from '../payment';
import UITypes from '../UITypes';
import { NcErrorCodexManager } from './nc-error-codex-manager';

export class NcErrorBase {
  constructor() {
    this._errorCodex = new NcErrorCodexManager();
  }
  protected _errorCodex: NcErrorCodexManager;
  get errorCodex() {
    return this._errorCodex;
  }

  authenticationRequired(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_AUTHENTICATION_REQUIRED,
      args
    );
  }

  apiTokenNotAllowed(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_API_TOKEN_NOT_ALLOWED,
      args
    );
  }

  workspaceNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WORKSPACE_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  workspaceSuspended(reason?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WORKSPACE_SUSPENDED, {
      params: reason,
      ...args,
    });
  }

  baseSuspended(reason?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_BASE_SUSPENDED, {
      params: reason,
      ...args,
    });
  }

  orgNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_ORG_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  columnAssociatedWithLink(_id: string, args: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_COLUMN_ASSOCIATED_WITH_LINK,
      args
    );
  }

  tableAssociatedWithLink(_id: string, args: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_TABLE_ASSOCIATED_WITH_LINK,
      args
    );
  }

  viewColumnNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_VIEW_COLUMN_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  baseNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_BASE_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  trashNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_TRASH_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  commentNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_COMMENT_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  parentInTrash(parentType: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_PARENT_IN_TRASH, {
      params: parentType,
      ...args,
    });
  }

  dashboardNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_DASHBOARD_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  interfaceNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INTERFACE_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  interfacePageNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INTERFACE_PAGE_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  /**
   * Write op attempted while previewing an interface as another USER — the
   * dedicated type lets the UI tell "you are previewing" apart from a real
   * permission denial.
   */
  interfacePreviewWriteBlocked(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INTERFACE_PREVIEW_WRITE_BLOCKED,
      {
        ...args,
      }
    );
  }

  chatSessionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_CHAT_SESSION_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  factoryMachineNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_FACTORY_MACHINE_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  factoryMachineVersionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_FACTORY_MACHINE_VERSION_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  chatMessageNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_CHAT_MESSAGE_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  chatArtifactNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_CHAT_ARTIFACT_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  appNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_APP_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  appVersionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_APP_VERSION_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  appTokenNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_APP_TOKEN_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  appTeamNotFound(idOrHandle: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_APP_TEAM_NOT_FOUND, {
      params: idOrHandle,
      ...args,
    });
  }

  appIntegrationGrantNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_APP_INTEGRATION_GRANT_NOT_FOUND,
      {
        params: id,
        ...args,
      },
    );
  }

  routineNotFound(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_ROUTINE_NOT_FOUND, {
      ...args,
    });
  }

  managedAppNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_MANAGED_APP_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  managedAppVersionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_MANAGED_APP_VERSION_NOT_FOUND,
      {
        params: id,
        ...args,
      },
    );
  }

  /** No published release exists for the managed app — keyed by app, not version. */
  publishedManagedAppVersionNotFound(
    managedAppId: string,
    args?: NcErrorArgs,
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_PUBLISHED_MANAGED_APP_VERSION_NOT_FOUND,
      {
        params: managedAppId,
        ...args,
      },
    );
  }

  marketplacePublisherNotFound(handle: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_MARKETPLACE_PUBLISHER_NOT_FOUND,
      {
        params: handle,
        ...args,
      },
    );
  }

  workflowNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WORKFLOW_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  workflowExecutionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_EXECUTION_NOT_FOUND,
      {
        params: id,
        ...args,
      },
    );
  }

  agentNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_AGENT_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  skillNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SKILL_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  /** A workspace or org MCP connector. */
  mcpConnectorNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_MCP_CONNECTOR_NOT_FOUND,
      { params: id, ...args },
    );
  }

  /** A person's own MCP connection; anyone else's reads as missing. */
  mcpConnectionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_MCP_CONNECTION_NOT_FOUND,
      { params: id, ...args },
    );
  }

  /** A model-facing connector tool name that none of the person's connections offers. */
  mcpToolNotFound(name: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_MCP_TOOL_NOT_FOUND, {
      params: name,
      ...args,
    });
  }

  /** An action the integration's provider does not offer. */
  integrationActionNotFound(name: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INTEGRATION_ACTION_NOT_FOUND,
      { params: name, ...args },
    );
  }

  /** A malformed `owner/repo` or `owner/repo/skillName`. */
  skillSourceInvalid(ref: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SKILL_SOURCE_INVALID, {
      params: ref,
      ...args,
    });
  }

  /** The upstream catalog could not be read — missing repo, or GitHub is down. */
  skillCatalogUnavailable(repo: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SKILL_CATALOG_UNAVAILABLE,
      {
        params: repo,
        ...args,
      },
    );
  }

  agentSessionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_AGENT_SESSION_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  widgetNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WIDGET_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  /** A saved widget config the renderer rejects — `widget` names it, `issues` lists the offending paths. */
  widgetValidation(widget: string, issues: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WIDGET_VALIDATION, {
      params: [widget, issues],
      ...args,
    });
  }

  viewSectionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_VIEW_SECTION_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  baseSectionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_BASE_SECTION_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  automationSectionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_AUTOMATION_SECTION_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  agentSectionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_AGENT_SECTION_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  apiClientNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_API_CLIENT_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  sourceNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SOURCE_NOT_FOUND, {
      params: id,
      ...args,
    });
  }
  noSourcesFound(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_DATA_SOURCES_NOT_FOUND,
      args
    );
  }

  tableNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_TABLE_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  userNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_USER_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  teamNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_TEAM_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  viewNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_VIEW_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  filterNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_FILTER_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  hookNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_HOOK_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  genericNotFound(resource: string, id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_GENERIC_NOT_FOUND, {
      params: [resource, id],
      ...args,
    });
  }

  requiredFieldMissing(field: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_REQUIRED_FIELD_MISSING,
      {
        params: field,
        ...args,
      }
    );
  }

  duplicateRecord(id: string | string[], args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_DUPLICATE_RECORD, {
      params: id,
      ...args,
    });
  }

  fieldNotFound(
    param:
      | string
      | {
          field: string;
          onSection?: string;
        }
      | null
      | undefined,
    args?: NcErrorArgs
  ): never {
    let message = '';
    if (typeof param === 'string') {
      message = `'${param}'`;
    } else if (param && typeof param === 'object') {
      const onSection = param.onSection ? ` on ${param.onSection}` : '';
      message = `'${param.field ?? 'unknown'}'${onSection}`;
    } else {
      message = `'unknown'`;
    }
    throw this.errorCodex.generateError(NcErrorType.ERR_FIELD_NOT_FOUND, {
      params: message,
      ...args,
    });
  }

  extensionNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_EXTENSION_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  invalidOffsetValue(offset: string | number, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INVALID_OFFSET_VALUE, {
      params: `${offset}`,
      ...args,
    });
  }
  invalidPageValue(page: string | number, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INVALID_PAGE_VALUE, {
      params: `${page}`,
      ...args,
    });
  }

  invalidPrimaryKey(value: any, pkColumn: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INVALID_PK_VALUE, {
      params: [value, pkColumn],
      ...args,
    });
  }

  invalidLimitValue(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INVALID_LIMIT_VALUE, {
      ...args,
    });
  }

  invalidFilter(filter: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INVALID_FILTER, {
      params: filter,
      ...args,
    });
  }

  invalidValueForField(
    payload:
      | string
      | { value: string; column: string; type: UITypes; reason?: string },
    args?: NcErrorArgs
  ): never {
    const withReason =
      typeof payload === 'object' && payload.reason
        ? `, reason: ${payload.reason}`
        : ``;
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INVALID_VALUE_FOR_FIELD,
      {
        params:
          typeof payload === 'string'
            ? payload
            : `Invalid value '${payload.value}' for type '${payload.type}' on column '${payload.column}'${withReason}`,
        ...args,
      }
    );
  }

  unsupportedFilterOperation(operation: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_UNSUPPORTED_FILTER_OPERATION,
      {
        params: operation,
        ...args,
      }
    );
  }

  valueLengthExceedLimit(
    payload: {
      column: string;
      type: UITypes;
      length: number;
      maxLength: number;
    },
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INVALID_VALUE_FOR_FIELD,
      {
        params: `Value length '${payload.length}' is exceeding allowed limit '${payload.maxLength}' for type '${payload.type}' on column '${payload.column}'`,
        ...args,
      }
    );
  }

  invalidSharedViewPassword(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INVALID_SHARED_VIEW_PASSWORD,
      {
        ...args,
      }
    );
  }

  invalidSharedDashboardPassword(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SHARED_DASHBOARD_PASSWORD_INVALID,
      {
        ...args,
      }
    );
  }

  invalidSharedInterfacePagePassword(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SHARED_INTERFACE_PAGE_PASSWORD_INVALID,
      {
        ...args,
      }
    );
  }

  invalidAttachmentJson(payload: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INVALID_ATTACHMENT_JSON,
      {
        params: payload,
        ...args,
      }
    );
  }

  notImplemented(feature: string = 'Feature', args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_NOT_IMPLEMENTED, {
      params: feature,
      ...args,
    });
  }

  internalServerError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INTERNAL_SERVER, {
      params: message,
      ...args,
    });
  }

  contextAlreadySet(modelName: string): never {
    return this.internalServerError(
      `${modelName} instance already has context — setModelContext called twice`,
    );
  }

  systemMisconfigured(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SYSTEM_MISCONFIGURED, {
      params: message,
      ...args,
    });
  }

  formulaError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_FORMULA, {
      params: message,
      ...args,
    });
  }

  formulaCircularRefError(message?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_CIRCULAR_REF_IN_FORMULA,
      {
        params: message ?? 'Circular reference detected in formula',
        ...args,
      }
    );
  }

  unauthorized(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_AUTHENTICATION_REQUIRED,
      {
        params: message,
        ...args,
      }
    );
  }

  forbidden(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_FORBIDDEN, {
      params: message,
      ...args,
    });
  }

  insufficientPrivilege(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INSUFFICIENT_PRIVILEGE,
      {
        params: message,
        ...args,
      }
    );
  }

  sourceDataReadOnly(name?: string) {
    this.forbidden(name ? `Source '${name}' is read-only` : 'The default source is read-only');
  }

  sourceMetaReadOnly(name?: string) {
    this.forbidden(name ? `Source '${name}' schema is read-only` : 'The default source schema is read-only');
  }

  systemFieldNonModifiable(): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SYSTEM_FIELD_NON_MODIFIABLE,
      {}
    );
  }

  integrationNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INTEGRATION_NOT_FOUND, {
      params: id,
      ...(args || {}),
    });
  }

  environmentNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_ENVIRONMENT_NOT_FOUND, {
      params: id,
      ...(args || {}),
    });
  }

  /**
   * A per-user integration was used by a user who hasn't connected their own
   * account (for the effective environment). Deliberately NOT a fallback to
   * the shared credential — that would silently escalate to the admin's
   * account. `details` carries what the client needs to render the
   * "Connect your account" prompt.
   */
  integrationUserCredentialRequired(
    param: {
      integrationId: string;
      title: string;
      sub_type?: string;
      environmentId?: string;
    },
    args?: NcErrorArgs,
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INTEGRATION_USER_CREDENTIAL_REQUIRED,
      {
        params: param.title,
        details: {
          integrationId: param.integrationId,
          sub_type: param.sub_type,
          environmentId: param.environmentId,
        },
        ...(args || {}),
      }
    );
  }

  /**
   * A per-user integration was referenced by a consumer that executes as a
   * configured identity rather than a real user (sync, workflows) — such
   * consumers must use shared-credential integrations. `details` carries what
   * the client needs to render a targeted fix-it (open the integration editor
   * / switch to shared).
   */
  integrationPerUserNotAllowed(
    param: {
      integrationId: string;
      title: string;
      sub_type?: string;
      consumer: 'sync' | 'workflows';
    },
    args?: NcErrorArgs,
  ): never {
    const consumerPhrase =
      param.consumer === 'sync' ? 'for sync' : 'in workflows';
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INTEGRATION_PER_USER_NOT_ALLOWED,
      {
        params: [param.title, consumerPhrase],
        details: {
          integrationId: param.integrationId,
          sub_type: param.sub_type,
          consumer: param.consumer,
        },
        ...(args || {}),
      }
    );
  }

  integrationAuthFailed(message?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INTEGRATION_AUTH_FAILED,
      {
        params: message,
        ...(args || {}),
      }
    );
  }

  integrationRequestFailed(message?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INTEGRATION_REQUEST_FAILED,
      {
        params: message,
        ...(args || {}),
      }
    );
  }

  syncConfigNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SYNC_CONFIG_NOT_FOUND, {
      params: id,
      ...(args || {}),
    });
  }

  cannotCalculateIntermediateOrderError(): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_CANNOT_CALCULATE_INTERMEDIATE_ORDER,
      {}
    );
  }

  reorderFailed(): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_REORDER_FAILED, {});
  }

  integrationLinkedWithMultiple(
    bases: BaseType[],
    sources: SourceType[],
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INTEGRATION_LINKED_WITH_BASES,
      {
        params: bases.map((s) => s.title).join(', '),
        details: {
          bases: bases.map((b) => {
            return {
              id: b.id,
              title: b.title,
            };
          }),
          sources: sources.map((s) => {
            return {
              id: s.id,
              base_id: s.base_id,
              title: s.alias,
            };
          }),
        },
        ...(args || {}),
      }
    );
  }

  invalidAttachmentUploadScope(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INVALID_ATTACHMENT_UPLOAD_SCOPE,
      args
    );
  }

  webhookError(message?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WEBHOOK_ERROR, {
      params: message,
      ...args,
    });
  }

  invalidWebhookUrl(url: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WEBHOOK_URL_INVALID, {
      ...args,
      params: `Invalid URl ${url || ''}`,
    });
  }

  planLimitExceeded(
    message: string,
    details: Omit<PlanLimitExceededDetailsType, 'higherPlan'>,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_PLAN_LIMIT_EXCEEDED, {
      params: message,
      ...args,
      details: {
        ...details,
        ...(details?.plan ? { higherPlan: HigherPlan[details.plan] } : {}),
      },
    });
  }

  creditPackNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_CREDIT_PACK_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  creditsExhausted(
    details?: CreditsExhaustedDetailsType,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_CREDITS_EXHAUSTED, {
      ...args,
      details,
    });
  }

  duplicateAlias(
    param: {
      type: 'table' | 'column' | 'view';
      alias: string;
      base: string;
      label?: string;
      additionalTrace?: Record<string, string>;
    },
    args?: NcErrorArgs
  ): never {
    const stackTrace = [
      ...Object.keys(param.additionalTrace ?? {}).map(
        (key) => `${key} '${param.additionalTrace[key]}'`
      ),
      `base '${param.base}'`,
    ].join(', ');
    throw this.errorCodex.generateError(NcErrorType.ERR_DUPLICATE_IN_ALIAS, {
      params: `Duplicate ${param.type} ${param.label ?? 'alias'} '${
        param.alias
      }' at ${stackTrace}`,
      ...args,
    });
  }

  allowedOnlySSOAccess(ncWorkspaceId: string): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SSO_LOGIN_REQUIRED, {
      params: ncWorkspaceId,
    });
  }
  allowedOnlySSOGeneratedToken(ncWorkspaceId: string): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SSO_GENERATED_TOKEN_REQUIRED,
      {
        params: ncWorkspaceId,
      }
    );
  }
  mfaSetupRequired(ncWorkspaceId: string): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_MFA_SETUP_REQUIRED, {
      params: ncWorkspaceId,
    });
  }
  clientUpgradeRequired(details: {
    platform: 'ios' | 'android' | null;
    minBuild: number | null;
    minOs: string | null;
  }): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_CLIENT_UPGRADE_REQUIRED,
      { details }
    );
  }
  maxPayloadLimitExceeded(limit: number, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_MAX_PAYLOAD_LIMIT_EXCEEDED,
      {
        params: limit.toString(),
        ...args,
      }
    );
  }
  baseUserError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_BASE_COLLABORATION, {
      params: message,
      ...args,
    });
  }

  orgUserError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_ORG_USER, {
      params: message,
      ...args,
    });
  }

  tableError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_TABLE_OP_FAILED, {
      params: message,
      ...args,
    });
  }

  columnError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_COLUMN_OP_FAILED, {
      params: message,
      ...args,
    });
  }

  baseError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_BASE_OP_FAILED, {
      params: message,
      ...args,
    });
  }

  maxWorkspaceLimitReached(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_MAX_WORKSPACE_LIMIT_REACHED,
      {
        ...args,
      }
    );
  }

  pluginTestError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_TEST_PLUGIN_FAILED, {
      params: message,
      ...args,
    });
  }

  relationFieldNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_RELATION_FIELD_NOT_FOUND,
      {
        params: id,
        ...args,
      }
    );
  }

  unSupportedRelation(relation: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_UNSUPPORTED_RELATION, {
      params: `Relation ${relation} is not supported`,
      ...args,
    });
  }

  // for nc-sql-executor, the error returned is possible to be an Error object
  // thus `error.message` is needed to access it
  externalError(error: string | Error, args?: NcErrorArgs): never {
    let message: string = '';
    if (['string'].includes(typeof error)) {
      message = `${error}`;
    } else if (typeof error === 'object') {
      if (error.message) {
        message = error.message;
      } else {
        // we log the error if we don't know the schema yet
        console.log(
          `Unknown error schema from nc-sql-executor: ${JSON.stringify(error)}`
        );
      }
    }
    if (!message || message === '') {
      // generic error message to prevent programmatic error to propagate to UI
      message = 'Error when executing query in external data source';
    }
    throw this.errorCodex.generateError(
      NcErrorType.ERR_IN_EXTERNAL_DATA_SOURCE,
      {
        params: message,
        ...args,
      }
    );
  }

  externalTimeOut(message?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_EXTERNAL_DATA_SOURCE_TIMEOUT,
      {
        params: message,
        ...args,
      }
    );
  }
  prohibitedSyncTableOperation(
    param: {
      modelName: string;
      operation: 'insert' | 'update' | 'delete' | 'create_form_view';
    },
    args?: NcErrorArgs
  ): never {
    let message = '';
    switch (param.operation) {
      case 'insert':
      case 'update':
      case 'delete':
        message = `Prohibited data insert / update / delete operation on synced table ${param.modelName}`;
        break;
      case 'create_form_view':
        message = `Form view creation is not supported for synced table ${param.modelName}`;
        break;
    }
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SYNC_TABLE_OPERATION_PROHIBITED,
      {
        params: message,
        ...args,
      }
    );
  }
  featureNotSupported(
    props: {
      feature: PlanFeatureTypes;
      isOnPrem?: boolean;
    },
    args?: NcErrorArgs
  ) {
    // Add-on-only: no plan tier grants it, so skip the upgrade prefix entirely.
    // Add-ons are sales-assisted on both cloud and on-prem (no self-serve purchase).
    const addonMessage = PlanFeatureAddonMessages[props.feature];
    if (addonMessage) {
      throw this.errorCodex.generateError(
        NcErrorType.ERR_FEATURE_NOT_SUPPORTED,
        {
          params: props.isOnPrem
            ? `${addonMessage} Contact sales to add it to your license.`
            : `${addonMessage} Contact sales to add it to your plan.`,
          ...args,
        }
      );
    }

    if (props.isOnPrem) {
      throw this.errorCodex.generateError(
        NcErrorType.ERR_FEATURE_NOT_SUPPORTED,
        {
          params: `Please upgrade your license ${
            PlanFeatureUpgradeMessages[props.feature] ?? 'to use this feature.'
          }`,
          ...args,
        }
      );
    }

    throw this.errorCodex.generateError(NcErrorType.ERR_FEATURE_NOT_SUPPORTED, {
      params: `Upgrade to a higher plan ${
        PlanFeatureUpgradeMessages[props.feature] ?? 'to use this feature.'
      }`,
      ...args,
    });
  }

  invalidRequestBody(message: string): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INVALID_REQUEST_BODY, {
      params: message,
    });
  }

  unprocessableEntity(message = 'Unprocessable entity'): never {
    throw new UnprocessableEntity(message);
  }

  testConnectionError(message = 'Unprocessable entity', code?: string): never {
    throw new TestConnectionError(message, code);
  }

  notAllowed(message = 'Not allowed'): never {
    throw new NotAllowed(message);
  }

  emailDomainNotAllowed(domain: string): never {
    throw new SsoError(
      `Email domain ${domain} is not allowed for this organization`
    );
  }

  metaError(param: { message: string; sql: string }): never {
    throw new MetaError(param);
  }

  notFound(message = 'Not found'): never {
    throw new NotFound(message);
  }

  badRequest(message): never {
    throw new BadRequestV2(message);
  }

  tooManyRequests(message?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_TOO_MANY_REQUESTS, {
      customMessage: message,
      ...args,
    });
  }

  optionsNotExists(props: {
    columnTitle: string;
    options: string[];
    validOptions: string[];
  }): never {
    throw new OptionsNotExistsError(props);
  }

  outOfSync(message: string): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_OUT_OF_SYNC, {
      params: message,
    });
  }

  filterVerificationFailed(errors: string[]): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_FILTER_VERIFICATION_FAILED,
      {
        params: errors.join(', '),
      }
    );
  }
  storageFileCreateError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_STORAGE_FILE_CREATE, {
      params: message,
      ...args,
    });
  }

  storageFileReadError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_STORAGE_FILE_READ, {
      params: message,
      ...args,
    });
  }

  storageFileDeleteError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_STORAGE_FILE_DELETE, {
      params: message,
      ...args,
    });
  }

  storageFileStreamError(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_STORAGE_FILE_STREAM, {
      params: message,
      ...args,
    });
  }
  subscriptionAlreadyExists(
    workspaceOrOrgId: string,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SUBSCRIPTION_ALREADY_EXISTS,
      {
        params: workspaceOrOrgId,
        ...args,
      }
    );
  }

  subscriptionNotFound(workspaceOrOrgId: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SUBSCRIPTION_NOT_FOUND,
      {
        params: workspaceOrOrgId,
        ...args,
      }
    );
  }

  planNotAvailable(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_PLAN_NOT_AVAILABLE,
      args
    );
  }

  seatCountMismatch(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SEAT_COUNT_MISMATCH, {
      params: 'There was a mismatch in the seat count, please try again',
      ...args,
    });
  }

  invalidPaymentPayload(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INVALID_PAYMENT_PAYLOAD,
      {
        params: 'Invalid payment payload',
        ...args,
      }
    );
  }

  stripeCustomerNotFound(customerId: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_STRIPE_CUSTOMER_NOT_FOUND,
      {
        params: customerId,
        ...args,
      }
    );
  }

  stripeSubscriptionNotFound(
    subscriptionId: string,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_STRIPE_SUBSCRIPTION_NOT_FOUND,
      {
        params: subscriptionId,
        ...args,
      }
    );
  }

  subscriptionOwnershipMismatch(
    entity: 'workspace' | 'org',
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SUBSCRIPTION_OWNERSHIP_MISMATCH,
      {
        params: `Subscription does not belong to the ${entity}`,
        ...args,
      }
    );
  }

  internalCustomerNotSupported(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_INTERNAL_CUSTOMER_NOT_SUPPORTED,
      {
        params: 'Internal customer not supported',
        ...args,
      }
    );
  }

  subscriptionCreateFailed(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_SUBSCRIPTION_CREATE_FAILED,
      {
        params: message,
        ...args,
      }
    );
  }

  stripeWebhookVerificationFailed(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_STRIPE_WEBHOOK_VERIFICATION_FAILED,
      {
        params: 'Webhook signature verification failed',
        ...args,
      }
    );
  }
  planAlreadyExists(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_PLAN_ALREADY_EXISTS, {
      params: id,
      ...args,
    });
  }

  workflowEmptyNode(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WORKFLOW_EMPTY_NODE, {
      ...args,
    });
  }

  workflowTriggerNodeNotFound(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_TRIGGER_NODE_NOT_FOUND,
      {
        ...args,
      }
    );
  }

  workflowNodeExecutionFailed(
    nodeTitle: string,
    error: string,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_NODE_EXECUTION_FAILED,
      {
        params: `Node "${nodeTitle}" failed: ${error}`,
        ...args,
      }
    );
  }

  workflowWaitingExecutions(count: number, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_WAITING_EXECUTIONS,
      {
        params: count.toString(),
        ...args,
      }
    );
  }

  workflowChangeInvalid(
    message: string,
    details: Record<string, unknown>,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_CHANGE_INVALID,
      { params: message, details, ...args }
    );
  }

  workflowRevisionConflict(
    currentRevision: number,
    details: Record<string, unknown>,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_REVISION_CONFLICT,
      { params: String(currentRevision), details, ...args }
    );
  }

  workflowNotReady(
    message: string,
    details?: Record<string, unknown>,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WORKFLOW_NOT_READY, {
      params: message,
      details,
      ...args,
    });
  }

  workflowNotPublished(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_NOT_PUBLISHED,
      { params: message, ...args }
    );
  }

  /** The workflow is turned off, so it can't run (409). */
  workflowDisabled(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_WORKFLOW_DISABLED, {
      params: message,
      ...args,
    });
  }

  workflowManualRunNotAllowed(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_MANUAL_RUN_NOT_ALLOWED,
      { params: message, ...args }
    );
  }

  /** The run isn't in a state the action applies to (409). */
  workflowExecutionState(message: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_EXECUTION_STATE,
      { params: message, ...args }
    );
  }

  workflowNodeTypeNotFound(type: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_NODE_TYPE_NOT_FOUND,
      { params: type, ...args }
    );
  }

  workflowStepNotReady(
    message: string,
    details?: Record<string, unknown>,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_STEP_NOT_READY,
      { params: message, details, ...args }
    );
  }

  workflowActivationFailed(
    message: string,
    details: Record<string, unknown>,
    args?: NcErrorArgs
  ): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_ACTIVATION_FAILED,
      { params: message, details, ...args }
    );
  }

  workflowMaxIterationsExceeded(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_MAX_ITERATIONS_EXCEEDED,
      {
        ...args,
      }
    );
  }

  workflowNodeNotFound(nodeTitle: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_WORKFLOW_NODE_NOT_FOUND,
      {
        params: `Node "${nodeTitle}" not found`,
        ...args,
      }
    );
  }

  scriptNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SCRIPT_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  rlsPolicyNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_RLS_POLICY_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  tableSyncNotFound(id: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_TABLE_SYNC_NOT_FOUND, {
      params: id,
      ...args,
    });
  }

  tableTrashNotSupported(tableTitle: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_TABLE_TRASH_NOT_SUPPORTED,
      {
        params: tableTitle,
        ...args,
      }
    );
  }

  recordRestoreConflict(details: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_RECORD_RESTORE_CONFLICT,
      {
        params: details,
        ...args,
      }
    );
  }

  recordConflict(details: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_RECORD_CONFLICT, {
      params: details,
      ...args,
    });
  }

  idempotencyKeyInUse(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_IDEMPOTENCY_KEY_IN_USE,
      args
    );
  }

  idempotencyKeyOutcomeUnknown(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_IDEMPOTENCY_KEY_OUTCOME_UNKNOWN,
      args
    );
  }

  idempotencyKeyMismatch(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_IDEMPOTENCY_KEY_MISMATCH,
      args
    );
  }

  recordNotTrashed(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_RECORD_NOT_TRASHED, {
      ...args,
    });
  }

  trashBatchLimitExceeded(limit: number, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_TRASH_BATCH_LIMIT_EXCEEDED,
      {
        params: limit.toString(),
        ...args,
      }
    );
  }

  methodNotAllowed(method: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_METHOD_NOT_ALLOWED, {
      params: `${method} method not allowed`,
      ...args,
    });
  }

  payloadTooLarge(limit?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_PAYLOAD_TOO_LARGE, {
      params: limit || '',
      ...args,
    });
  }

  licenseRequired(
    operation?: string,
    reason?: LicenseInactiveReason,
    args?: NcErrorArgs,
  ): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_LICENSE_REQUIRED, {
      params: [operation || '', reason || ''],
      details: reason ? { licenseInactiveReason: reason } : undefined,
      ...args,
    });
  }

  licenseSuspended(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_LICENSE_SUSPENDED, {
      ...args,
    });
  }

  environmentLaneBlocked(message?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_ENVIRONMENT_LANE_BLOCKED,
      {
        params: message || '',
        ...args,
      }
    );
  }

  environmentProductionLocked(message?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_ENVIRONMENT_PRODUCTION_LOCKED,
      {
        params: message || '',
        ...args,
      }
    );
  }

  snapshotBlocked(message?: string, args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SNAPSHOT_BLOCKED, {
      params: message || '',
      ...args,
    });
  }

  abuseReportingDisabled(args?: NcErrorArgs): never {
    throw this.errorCodex.generateError(
      NcErrorType.ERR_ABUSE_REPORTING_DISABLED,
      { params: '', ...args }
    );
  }
}
