export default class NocoSocket {
  public static ioServer;

  public static handleConnection(..._args: unknown[]) {}

  public static broadcastEvent(..._args: unknown[]) {}

  public static broadcastDataEvent(..._args: unknown[]) {}

  public static broadcastBulkDataEvent(..._args: unknown[]) {}

  public static broadcastTableRowsChanged(..._args: unknown[]) {}

  public static broadcastEventToBaseUsers(..._args: unknown[]) {}

  public static broadcastEventToWorkspaceUsers(..._args: unknown[]) {}

  public static broadcastEventToUser(..._args: unknown[]) {}

  public static async resubscribeUsers(..._args: unknown[]) {}

  public static async disconnectUsers(_userIds: string[]) {}

  public static async disconnectSession(_userId: string, _sid: string) {}
}
