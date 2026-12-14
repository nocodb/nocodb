export enum AppRepoStatus {
  ACTIVE = 'active',
  /** The remote branch has commits the app doesn't; auto-push waits for Overwrite or Disconnect. */
  DIVERGED = 'diverged',
  ERROR = 'error',
}

/** Whether the builder agent can be asked to merge GitHub in, and what would conflict. */
export interface AppRepoMergeCheck {
  remote_sha: string;
  conflicts: string[];
  feasible: boolean;
  reason?: string;
}

/** Commits on GitHub waiting for a maker to apply them. */
export interface AppRepoPending {
  sha: string;
  commits: Array<{ sha: string; author: string; message: string }>;
  /** GitHub's history was rewritten: applying replaces the draft. */
  forced?: boolean;
  /** `commits` may not be everything that applying brings in. */
  partial?: boolean;
  /** Unset for rewritten history, or when GitHub couldn't be asked. */
  files?: { path: string; status: string }[];
  /** More files changed than `files` holds. */
  more_files?: boolean;
  at: string;
}

/** A merge the current build turn is carrying. */
export interface AppRepoResolving {
  remote_sha: string;
  /** The app's head before the merge: where an unresolved one is undone to. */
  base_sha: string;
  conflicts: string[];
  /** Conflicts git marked in the text. The others (binary, delete) need `git add`. */
  marker_files: string[];
  at: string;
}

/** What the sync records on the row beyond its columns. */
export interface AppRepoMeta {
  pending?: AppRepoPending;
  merge?: AppRepoMergeCheck;
  resolving?: AppRepoResolving;
  resolve_requested?: boolean;
  resolve_sha?: string;
  resolve_error?: string;
  apply_error?: string;
  /** Server-side start times; the API returns `pushing` / `applying` instead. */
  pushing_since?: number;
  applying_since?: number;
  pushing?: boolean;
  applying?: boolean;
  pushing_head?: string;
  last_pull?: { sha: string; at: string };
  pull_attempt?: { sha: string; outcome: string; at: string };
}

/** The GitHub repository a built app's source is pushed to on every build. */
export interface AppRepoType {
  id?: string;
  fk_workspace_id?: string;
  base_id?: string;
  fk_app_id?: string;
  fk_integration_id?: string;
  provider_repo_id?: string;
  full_name?: string;
  branch?: string;
  is_private?: boolean;
  status?: AppRepoStatus;
  last_pushed_sha?: string | null;
  last_pushed_at?: string | null;
  last_error?: string | null;
  meta?: AppRepoMeta;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
  /** Derived: `https://github.com/<full_name>`. */
  html_url?: string;
}

/** Where a new repo can be created: the user's own account or an org the App is installed on. */
export interface AppRepoOwner {
  /** The GitHub App connection this account is reached through. */
  fk_integration_id: string;
  login: string;
  type: 'User' | 'Organization';
  avatar_url?: string;
  /** False for the personal account when the acting user didn't create the connection. */
  can_create: boolean;
  /** Connected before NocoDB kept what repo creation needs; reconnecting fixes it. */
  needs_reconnect?: boolean;
}
