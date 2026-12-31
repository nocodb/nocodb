import * as React from 'react';
import { CODE_BG, MONO } from '~/services/mail/templates/components/tokens';

/** Dark code block. Lines starting with `#` render as comments. */
export const CodeBlock = ({ code }: { code: string }) => (
  <table
    role="presentation"
    cellPadding={0}
    cellSpacing={0}
    border={0}
    width="100%"
    style={{ margin: '0 0 16px', borderCollapse: 'separate' }}
  >
    <tbody>
      <tr>
        <td
          style={{
            padding: '14px 16px',
            backgroundColor: CODE_BG,
            // Invisible in light; RootWrapper turns it into a ring in dark.
            border: `1px solid ${CODE_BG}`,
            borderRadius: 8,
            fontFamily: MONO,
            fontSize: 13,
            lineHeight: '1.65',
            color: '#E8E8EC',
            wordBreak: 'break-all',
          }}
        >
          {code.split('\n').map((line, i) => (
            <div
              key={i}
              style={line.startsWith('#') ? { color: '#7D808A' } : undefined}
            >
              {line || ' '}
            </div>
          ))}
        </td>
      </tr>
    </tbody>
  </table>
);
