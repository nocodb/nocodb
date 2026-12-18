/** Mobile push: device registration and the payload a push carries. */

export type PushPlatform = 'ios' | 'android';

/** iOS debug builds get sandbox APNs tokens; everything else is production. */
export type PushEnvironment = 'sandbox' | 'production';

export const PUSH_PLATFORMS: readonly PushPlatform[] = ['ios', 'android'];
export const PUSH_ENVIRONMENTS: readonly PushEnvironment[] = [
  'sandbox',
  'production',
];

/** `pushDeviceRegister` body: this app install's token, for the current session. */
export interface PushDeviceRegisterReq {
  platform: PushPlatform;
  environment: PushEnvironment;
  token: string;
  app_version?: string;
}

export interface PushDeviceUnregisterReq {
  token: string;
}

/**
 * Whether this server can deliver push to the asked platform (any, when not
 * asked); the app hides push settings when not.
 */
export interface PushStatusType {
  available: boolean;
  platforms: PushPlatform[];
  /**
   * Set on a self-hosted server that pushes through NocoDB Cloud: the app
   * registers a handle sealed to `installation_id`, never its raw token. The
   * app seals only at the NocoDB Cloud origin built into it, never at an
   * address a server gives.
   */
  relay?: PushRelayType;
}

export interface PushRelayType {
  installation_id: string;
}

/** `POST <NocoDB Cloud>/api/v2/public/push/handles`, no session. */
export interface PushHandleReq {
  token: string;
  platform: PushPlatform;
  environment: PushEnvironment;
  installation_id: string;
}

export interface PushHandleResponse {
  /** Register this as the device token; renew before `expires_at`. */
  handle: string;
  expires_at: string;
}

/** `POST <NocoDB Cloud>/api/v2/public/push/handles/revoke` on sign-out. */
export interface PushHandleRevokeReq {
  handle: string;
}

/**
 * The `data` of every push: string values only (FCM requires it). The app
 * opens `notification_id` on tap.
 */
export interface PushNotificationData {
  notification_id: string;
  type: string;
  [key: string]: string;
}
