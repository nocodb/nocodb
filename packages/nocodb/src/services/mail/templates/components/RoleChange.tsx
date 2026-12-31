import * as React from 'react';
import { KeyValue } from '~/services/mail/templates/components/KeyValue';
import { Strong, Text } from '~/services/mail/templates/components/Typography';

/** "Role  Creator → Editor", then what the new role can do. Takes reader-facing titles. */
export const RoleChange = ({
  from,
  to,
  ability,
}: {
  from?: string;
  to: string;
  ability?: string;
}) => (
  <>
    <KeyValue
      rows={[
        {
          label: 'Role',
          value: to ? (
            <>
              {from && from !== to ? `${from} → ` : ''}
              <Strong>{to}</Strong>
            </>
          ) : null,
        },
      ]}
    />
    {ability ? (
      <div style={{ marginTop: 14 }}>
        <Text last>{ability}</Text>
      </div>
    ) : null}
  </>
);
