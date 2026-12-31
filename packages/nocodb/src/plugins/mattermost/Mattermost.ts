import { Logger } from '@nestjs/common';
import axios from 'axios';
import { OperationSource } from 'nocodb-sdk';
import type { IWebhookNotificationAdapter } from '~/types/nc-plugin';
import { getFilteredAgents } from '~/utils/ssrf';

const logger = new Logger('Mattermost');

export default class Mattermost implements IWebhookNotificationAdapter {
  public init(): Promise<any> {
    return Promise.resolve(undefined);
  }

  public async sendMessage(text: string, payload: any): Promise<any> {
    for (const { webhook_url } of payload?.channels || []) {
      try {
        return await axios.post(
          webhook_url,
          { text },
          getFilteredAgents({
            url: webhook_url,
            source: OperationSource.PLUGINS,
          }),
        );
      } catch (e) {
        // the error object carries the request config, secrets included
        logger.warn(
          `Mattermost notification failed: ${e?.message} ${e?.code ?? ''}`,
        );
        throw e;
      }
    }
  }
}
