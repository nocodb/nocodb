import { Injectable } from '@nestjs/common';
import type { OPERATION_SCOPES } from '~/controllers/internal/operationScopes';
import type { NcContext, NcRequest } from 'nocodb-sdk';
import type {
  InternalApiModule,
  InternalPOSTResponseType,
} from '~/utils/internal-type';
import { McpTokenService } from '~/services/mcp.service';

@Injectable()
export class McpPostOperations
  implements InternalApiModule<InternalPOSTResponseType>
{
  constructor(protected readonly mcpService: McpTokenService) {}
  operations = [
    'mcpCreate' as const,
    'mcpUpdate' as const,
    'mcpDelete' as const,
  ];
  httpMethod = 'POST' as const;

  // An anonymous shared-base session is authorized as `viewer`, which holds the
  // MCP grants — so without this it can mint API-capable MCP tokens.
  publicBaseBlockedOperations = [
    'mcpCreate' as const,
    'mcpUpdate' as const,
    'mcpDelete' as const,
  ];

  // A leaked API token must not mint MCP tokens that outlive its revocation.
  apiTokenBlockedOperations = [...this.operations];

  async handle(
    context: NcContext,
    {
      payload,
      req,
      operation,
    }: {
      workspaceId: string;
      baseId: string;
      operation: keyof typeof OPERATION_SCOPES;
      payload: any;
      req: NcRequest;
    },
  ): InternalPOSTResponseType {
    switch (operation) {
      case 'mcpCreate':
        return await this.mcpService.create(context, payload, req);
      case 'mcpUpdate':
        return await this.mcpService.regenerateToken(
          context,
          payload.tokenId,
          payload,
          req,
        );
      case 'mcpDelete':
        return await this.mcpService.delete(context, payload.tokenId, req);
    }
  }
}
