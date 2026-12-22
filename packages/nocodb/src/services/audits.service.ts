import { Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { UITypes } from 'nocodb-sdk';
import type { NcContext } from '~/interface/config';
import type { PagedResponseImpl } from '~/helpers/PagedResponse';
import type { RecordAuditFilter, RecordAuditPerson } from '~/models/Audit';
import { AppHooksListenerService } from '~/services/app-hooks-listener.service';
import { Audit, Model, PresignedUrl, Source } from '~/models';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { processConcurrently } from '~/utils/dataUtils';
import { signableAttachmentFilter } from '~/helpers/attachmentHelpers';

@Injectable()
export class AuditsService {
  constructor(
    protected readonly appHooksListenerService: AppHooksListenerService,
    protected readonly appHooksService: AppHooksService,
  ) {}

  async recordAuditList(
    context: NcContext,
    param: {
      row_id: string;
      fk_model_id: string;
      cursor?: string;
      retentionLimit?: number;
      /** Adds everyone in the record's history to the first page. */
      withPeople?: boolean;
    } & RecordAuditFilter,
  ) {
    const audits: PagedResponseImpl<Audit> & { people?: RecordAuditPerson[] } =
      await Audit.recordAuditList(context, param);

    if (param.withPeople && !param.cursor) {
      const { retentionLimit } = param;
      audits.people = await Audit.recordAuditPeople(context, {
        fk_model_id: param.fk_model_id,
        row_id: param.row_id,
        since: Number.isFinite(retentionLimit)
          ? dayjs().subtract(retentionLimit, 'day').toISOString()
          : undefined,
      });
    }

    const model = await Model.get(context, param.fk_model_id);
    const source = model
      ? await Source.get(context, model.source_id)
      : undefined;

    // An audit keeps a cell's old value even when it was text a conversion to Attachment hadn't cleaned yet.
    const isSignable = await signableAttachmentFilter(context, {
      source,
      requireHeld: true,
      values: audits.list.flatMap((audit) => {
        try {
          const { column_meta, data, old_data } = JSON.parse(
            audit.details || '{}',
          );
          return Object.values<{ title: string; type: string }>(
            column_meta || {},
          )
            .filter((col) => col.type === UITypes.Attachment)
            .flatMap((col) => [data?.[col.title], old_data?.[col.title]]);
        } catch {
          return [];
        }
      }),
    });

    for (const audit of audits.list) {
      try {
        const details = JSON.parse(audit.details || '{}');
        const { column_meta, data, old_data } = details as {
          column_meta: Record<
            string,
            { id: string; title: string; type: string }
          >;
          data: Record<string, any>;
          old_data: Record<string, any>;
        };

        for (const col of Object.values(column_meta || {})) {
          // re-generate new signedUrl for attachment files
          // to prevent it from expiring when displayed
          if (col.type === UITypes.Attachment) {
            if (data && data[col.title]) {
              await processConcurrently(
                data[col.title],
                async (item: any) => {
                  if (isSignable && !isSignable(item)) return;
                  try {
                    await PresignedUrl.signAttachment({
                      attachment: item,
                      filename: item.title,
                    });
                  } catch (e) {}
                },
                15,
              );
            }

            if (old_data && old_data[col.title]) {
              await processConcurrently(
                old_data[col.title],
                async (item: any) => {
                  if (isSignable && !isSignable(item)) return;
                  try {
                    await PresignedUrl.signAttachment({
                      attachment: item,
                      filename: item.title,
                    });
                  } catch (e) {}
                },
                15,
              );
            }
          }
        }

        audit.details = JSON.stringify(details);
      } catch (e) {}
    }

    return audits;
  }
}
