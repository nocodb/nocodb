import { ApiTokenPermissionLevel } from '~/lib/apiToken';
import type {
  ApiTokenPermissionCategory,
  ApiTokenPermissions,
  ApiTokenScopeEntry,
} from '~/lib/apiToken';

/**
 * The `nc_mcp_tokens.permissions` column, as stored.
 *
 * A **missing `scopes` array** is the legacy marker, and it does not mean "no
 * access": it means the credential predates scopes and carries the user's own
 * authority, pinned to the base it was created for. That is what every MCP
 * token minted before this shape existed does, and rewriting those rows would
 * change live credentials nobody asked us to touch — so the absence of scopes
 * IS the migration. `grantFromMcpToken` is the one place that reading lives.
 */
export interface McpTokenStoredPermissions {
  version: 1;
  scopes?: ApiTokenScopeEntry[];
  /**
   * The tools this credential may call, by name.
   *
   * Present means the grant is per tool: the scope rows say *where* it reaches
   * and this says *what* it may call, and the category levels on those rows are
   * not consulted. Absent means the older category-shaped grant, which is what
   * a fine-grained PAT used over MCP still carries.
   *
   * An allowlist rather than a denylist on purpose — a tool added in a later
   * release is not silently granted to a credential someone approved before it
   * existed.
   */
  tools?: string[];
  /**
   * Bases this credential itself brought into existence. Its authority reaches
   * them however narrow its scopes are: an agent that cannot open the base it
   * was just told to create cannot build anything.
   */
  created_bases?: string[];
  /**
   * Workspaces this credential created. Grants no reach: it only marks which
   * workspaces `deleteWorkspace` may remove.
   */
  created_workspaces?: string[];
  /**
   * Destructive or side-effecting tools the owner switched on for this
   * credential. Never implied by `tools`, nor by a missing `tools`: a tool in
   * `MCP_OPT_IN_TOOLS` registers only when named here.
   */
  opt_in_tools?: McpOptInTool[];
}

/**
 * Tools no credential gets by default — including a legacy one, or one without
 * a `tools` allowlist. Each is switched on by its owner, per MCP connection or
 * per OAuth consent; every tool here is available on both.
 */
export const MCP_OPT_IN_TOOLS = [
  'deleteBase',
  'executeWorkflow',
  'runWorkflowDraftSteps',
  'testHook',
  'retryExecution',
  'resumeExecution',
  'deleteRecordsByCondition',
  'runButtonField',
  'deleteWorkspace',
  'restoreSnapshot',
  // Cloud, NC_MCP_SQL_USERS only: offered to no one else.
  'runSql',
] as const;

export type McpOptInTool = (typeof MCP_OPT_IN_TOOLS)[number];

export function isMcpOptInTool(name: string): name is McpOptInTool {
  return (MCP_OPT_IN_TOOLS as readonly string[]).includes(name);
}

/** The same column read as a scoped credential — `scopes` present. */
export interface McpTokenPermissionsJson extends McpTokenStoredPermissions {
  /** Same rows a fine-grained PAT carries, so one picker feeds both surfaces. */
  scopes: ApiTokenScopeEntry[];
}

/**
 * How a tool is classified, read off its own registration. The grant is per
 * tool, not per group — this is what the picker groups the list by, and what
 * lets `delete` be called out on the rows that destroy something.
 */
export enum McpToolGroupKey {
  READ = 'read',
  WRITE = 'write',
  DELETE = 'delete',
}

/**
 * The rows of the connection picker. Each tool family the server registers
 * folds into one of these; the picker offers a level per section, and the
 * grant is still written out as the tool names that level implies.
 */
export enum McpToolSection {
  ACCOUNT = 'account',
  RECORDS = 'records',
  SCHEMA = 'schema',
  VIEWS = 'views',
  AUTOMATION = 'automation',
  INTERFACES = 'interfaces',
  ACCESS = 'access',
  PLATFORM = 'platform',
}

/** One tool, as the connection picker lists it. */
export interface McpToolCatalogEntry {
  name: string;
  title: string;
  group: McpToolGroupKey;
  section: McpToolSection;
  /** What the tool does, as its registration tells the MCP client. */
  description?: string;
  /** In `MCP_OPT_IN_TOOLS`: switched on through `opt_in_tools`, not `tools`. */
  opt_in?: boolean;
  /**
   * For an opt-in tool: the category and level its operation needs on a
   * category-shaped (scope-locked) grant. Absent when no level can reach it.
   */
  opt_in_requires?: McpOptInToolRequirement;
}

/** The category level a scope-locked grant needs to call an opt-in tool. */
export interface McpOptInToolRequirement {
  category: ApiTokenPermissionCategory;
  level: ApiTokenPermissionLevel;
}

const PERMISSION_LEVEL_RANK: Record<ApiTokenPermissionLevel, number> = {
  [ApiTokenPermissionLevel.NONE]: 0,
  [ApiTokenPermissionLevel.READ]: 1,
  [ApiTokenPermissionLevel.WRITE]: 2,
  [ApiTokenPermissionLevel.DELETE]: 3,
};

/**
 * Whether category levels reach an opt-in tool's requirement. A missing
 * requirement reaches nothing.
 */
export function mcpCategoriesReach(
  categories: ApiTokenPermissions | null | undefined,
  requires: McpOptInToolRequirement | undefined
): boolean {
  if (!requires) return false;

  const held = categories?.[requires.category] ?? ApiTokenPermissionLevel.NONE;

  return PERMISSION_LEVEL_RANK[held] >= PERMISSION_LEVEL_RANK[requires.level];
}

/** The header an MCP client sends its credential in. */
export const MCP_TOKEN_HEADER = 'xc-mcp-token';

/**
 * How an MCP session exposes its tools, chosen by the endpoint the client called.
 *
 * - `flat` (`/mcp`): every allowed tool is in `tools/list`.
 * - `discovery` (`/mcp-discovery`): only core tools are listed; the rest sit
 *   behind `listTools`/`callTool`. For clients that cap the tool list at 100
 *   and cannot defer schemas.
 */
export type McpToolMode = 'flat' | 'discovery';

/** The path of the `discovery` endpoint, without a leading slash. */
export const MCP_DISCOVERY_PATH = 'mcp-discovery';
