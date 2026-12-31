import * as React from 'react';
import {
  HAIRLINE_BOTTOM,
  INK,
  INK3,
  MONO,
} from '~/services/mail/templates/components/tokens';

export interface KeyValueRow {
  label: React.ReactNode;
  value: React.ReactNode;
  /** Render the value in mono, for ids and invoice numbers. */
  mono?: boolean;
}

export const KeyValue = ({ rows }: { rows: KeyValueRow[] }) => {
  const shown = rows.filter(
    (r) => r.value !== null && r.value !== undefined && r.value !== '',
  );
  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      width="100%"
      style={{ margin: '6px 0 4px', fontSize: 14.5, lineHeight: '1.5' }}
    >
      <tbody>
        {shown.map((r, i) => {
          const border = i < shown.length - 1 ? HAIRLINE_BOTTOM : undefined;
          return (
            <tr key={i}>
              <td
                valign="top"
                className="nc-kv-label"
                style={{
                  width: '40%',
                  padding: '10px 12px 10px 0',
                  ...border,
                  color: INK3,
                }}
              >
                {r.label}
              </td>
              <td
                valign="top"
                style={{
                  padding: '10px 0',
                  ...border,
                  color: INK,
                  wordBreak: 'break-word',
                  ...(r.mono ? { fontFamily: MONO, fontSize: 13.5 } : {}),
                }}
              >
                {r.value}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};
