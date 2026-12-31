import type { ComputedRef, Ref, ToRefs } from 'vue'
import type { WritableComputedRef } from '@vue/reactivity'
import type { JwtPayload } from 'jwt-decode'
import type { AxiosInstance } from 'axios'
import type { CurrencyDefaults, MapProvider, RoadmapHqMode, WhiteLabelConfig } from 'nocodb-sdk'
import type { NcBreakpoint } from '~/lib/constants'

export interface AppInfo {
  ncSiteUrl: string
  authType: 'jwt' | 'none'
  allowLocalUrl: boolean
  connectToExternalDB: boolean
  defaultLimit: number
  /** Instance default currency for new currency fields (NC_DEFAULT_CURRENCY_CODE / NC_DEFAULT_CURRENCY_LOCALE). */
  defaultCurrency?: CurrencyDefaults
  defaultGroupByLimit: {
    limitGroup: number
    limitRecord: number
  }
  firstUser: boolean
  env: string
  githubAuthEnabled: boolean
  googleAuthEnabled: boolean
  oidcAuthEnabled: boolean
  oidcProviderName: string | null
  ncMin: boolean
  oneClick: boolean
  baseHasAdmin: boolean
  teleEnabled: boolean
  /** All-fields grid search and base record search are shown (NC_GLOBAL_SEARCH=on). */
  globalSearchEnabled?: boolean
  errorReportingEnabled: boolean
  auditEnabled: boolean
  undoRedoEnabled: boolean
  /** The socket.io layer is served. False with NC_DISABLE_REALTIME=true: no socket is opened. */
  realtimeEnabled?: boolean
  docsRealtimeEnabled?: boolean
  /** Yjs co-editing of long-form fields. Opt-in per deployment (NC_COLLAB_REALTIME). */
  collabRealtimeEnabled?: boolean
  type: string
  version: string
  ee?: boolean
  ncAttachmentFieldSize: number
  ncMaxAttachmentsAllowed: number
  ncMaxTextLength: number
  ncDataImportFileSize: number
  ncGridMaxSelectionLimit: number
  /** Most rows a bulk update-all can undo; past it the update isn't recorded for undo. */
  ncBulkUpdateUndoLimit: number
  isCloud: boolean
  automationLogLevel: 'OFF' | 'ERROR' | 'ALL'
  baseHostName?: string
  /** Public base domain published apps are served under (`<slug>.<domain>`); null when app serving isn't configured. */
  appsBaseDomain?: string | null
  /** Apps have compute to build and run on: their own, or on-prem the gateway's. */
  computeAvailable?: boolean
  disableEmailAuth: boolean
  mainSubDomain?: string
  dashboardPath: string
  inviteOnlySignup: boolean
  restrictWorkspaceCreation: boolean
  allowEmailSigninWithSso: boolean
  allowReportingAbuse?: boolean
  samlAuthEnabled: boolean
  samlProviderName: string | null
  giftUrl: string
  feedEnabled: boolean
  sentryDSN: string
  sentryEnvironment: string | null
  isOnPrem: boolean
  licenseServerUrl?: string
  isPostgres: boolean
  isAirgapped: boolean
  managedGatewayEnabled: boolean
  onPremPlan: Record<string, any> | null
  onPremPlanTitle?: string | null
  seatLimit: number | null
  isTrial: boolean
  isTrialExpired: boolean
  licenseExpiryTime: number
  defaultWorkspaceId: string | null
  stripePublishableKey?: string
  marketingRootUrl?: string
  templatesRootUrl?: string
  templateSourceOrigins?: string[]
  openReplayKey?: string | null
  openReplayMobileKey?: string | null
  openReplayIngestPoint?: string | null
  openReplayCanvas?: boolean
  posthogKey?: string | null
  disableSupportChat: boolean
  disableOnboardingFlow: boolean
  disableTours: boolean
  /** The server has an ElevenLabs key, so voice input can use it. */
  voiceInputEnabled?: boolean
  iframeWhitelistDomains?: Array<string>
  disableGroupByAggregation?: boolean
  sendRecordMaxRecipients?: number
  mapProvider?: MapProvider
  defaultOrgId?: string
  /** Sanitized white-label config — null when disabled or not licensed */
  whiteLabel?: WhiteLabelConfig | null
  /** Cloud HQ roadmap rollout: off, staff only, or everyone. */
  hqRoadmap?: RoadmapHqMode
  /** USD value of the HQ roadmap gift card. */
  hqRoadmapRewardAmount?: number
  /** Cloud NC_SEAT_PRICING_V2: Free counts on the v2 seat model. */
  seatPricingV2?: boolean
  /** EE: "Continue with Claude / ChatGPT" providers whose client id and secret are set. */
  aiAccountProviders?: AiAccountProvider[]
  /** EE Cognito client config; fields are empty when Cognito isn't set up. */
  cognito?: {
    aws_project_region?: string
    aws_cognito_region?: string
    aws_user_pools_id?: string
    aws_user_pools_web_client_id?: string
    oauth: {
      domain?: string
      redirectSignIn?: string
      redirectSignOut?: string
    }
    apple_enabled?: boolean
  }
}

export type AiAccountProvider = 'claude' | 'chatgpt'

export interface StoredState {
  token: string | null
  lang: keyof typeof Language
  darkMode: boolean
  filterAutoSave: boolean
  includeM2M: boolean
  showNull: boolean
  currentVersion: string | null
  latestRelease: string | null
  hiddenRelease: string | null
  isMobileMode: boolean | null
  activeBreakpoint: NcBreakpoint | null
  lastOpenedWorkspaceId: string | null
  gridViewPageSize: number
  leftSidebarSize: {
    old: number
    current: number
  }
  isAddNewRecordGridMode: boolean
  syncDataUpvotes: string[]
  giftBannerDismissedCount: number
  isLeftSidebarOpen: boolean
  lastUsedAuthMethod: 'google' | 'apple' | 'oidc' | 'sso' | 'email' | null
}

export type State = ToRefs<Omit<StoredState, 'token'>> & {
  storage: Ref<StoredState>
  user: Ref<User | null>
  token: WritableComputedRef<StoredState['token']>
  jwtPayload: ComputedRef<(JwtPayload & User) | null>
  /**
   * Route-independent view of the persisted login token/payload. Unlike `token`
   * (masked to '' on shared base/erd/view routes so those stay guest), these
   * reflect the real login session even on a shared route — needed by the
   * "require sign-in" shared form to recognise a genuinely logged-in user.
   */
  realToken: ComputedRef<string>
  jwtPayloadReal: ComputedRef<(JwtPayload & User) | null>
  timestamp: Ref<number>
  runningRequests: ReturnType<typeof useCounter>
  error: Ref<any>
  appInfo: Ref<AppInfo>
  appInfoStatus: Ref<'idle' | 'loading' | 'loaded' | 'error'>
}

export interface Getters {
  signedIn: ComputedRef<boolean>
  /**
   * Like `signedIn` but derived from the unmasked `realToken`, so it stays true
   * on shared-view routes when the user has a real login session. Use this
   * (not `signedIn`) for the "require sign-in" shared form gate/banner.
   */
  signedInReal: ComputedRef<boolean>
  /** The real logged-in user derived from `realToken`, or null. */
  signedInUserReal: ComputedRef<User | null>
  isSsoUser: ComputedRef<boolean>
  isLoading: WritableComputedRef<boolean>
  getResponsiveValue: <T>(mobile: T, desktop: T) => T
}

export interface SignOutParams {
  redirectToSignin?: boolean
  signinUrl?: string
  skipRedirect?: boolean
  skipApiCall?: boolean
  /** Stay on this page: a Cognito hosted-UI session is ended here, without the redirect to Cognito's logout. */
  stayOnPage?: boolean
}

export interface Actions {
  signOut: (signOutParams?: SignOutParams) => Promise<void>
  signIn: (token: string, keepProps?: boolean) => void
  /** Hand a sign-in that still needs its TOTP code to the signin page; a no-op without 2FA (CE). */
  stageTwoFactorChallenge: (twoFactorToken: string) => void
  refreshToken: (params: {
    axiosInstance?: AxiosInstance
    // Named to match both implementations. The interface previously said
    // `skipLogout`, which neither reads, so callers passing it were silently
    // ignored and refreshToken signed out on its own.
    skipSignOut?: boolean
    cognitoOnly?: boolean
  }) => Promise<string | null | void>
  loadAppInfo: () => void
  setIsMobileMode: (isMobileMode: boolean) => void
  setActiveBreakpoint: (breakpoint: NcBreakpoint) => void
  navigateToProject: (params: { workspaceId?: string; baseId?: string; query?: any }) => void
  /**
   * params `tableTitle, viewTitle, scriptTitle ,dashboardTitle,workflowTitle` will be used for readable url slug
   */
  ncNavigateTo: (params: {
    workspaceId?: string
    baseId?: string
    query?: any
    tableId?: string
    tableTitle?: string
    viewId?: string
    viewTitle?: string
    scriptId?: string
    scriptTitle?: string
    dashboardId?: string
    dashboardTitle?: string
    workflowId?: string
    workflowTitle?: string
    interfaceId?: string
    interfacePageId?: string
    /** Append `/edit` — the interface builder. Omit for the viewer. */
    interfaceEdit?: boolean
    /** Append `/preview` — the builder's in-place consumer rendering (EE; ignored when interfaceEdit is set). */
    interfacePreview?: boolean
    /** Navigate to the interfaces list (no specific interface). */
    interfaces?: boolean
    replace?: boolean
    newTab?: boolean
  }) => void
  getBaseUrl: (workspaceId: string) => string | undefined
  getMainUrl: (workspaceId: string) => string | undefined
  setGridViewPageSize: (pageSize: number) => void
  setLeftSidebarSize: (params: { old?: number; current?: number }) => void
  setAddNewRecordGridMode: (isGridMode: boolean) => void
  updateSyncDataUpvotes: (upvotes: string[]) => void
}

export type ReadonlyState = Readonly<Pick<State, 'token' | 'user'>> & Omit<State, 'token' | 'user'>

export type UseGlobalReturn = Getters & Actions & ReadonlyState
