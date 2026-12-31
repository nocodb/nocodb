import * as React from 'react';
import {
  INK,
  INK2,
  LINE,
  SUNKEN,
} from '~/services/mail/templates/components/tokens';

const TONES = {
  neutral: { bg: SUNKEN, border: LINE, text: INK2, strong: INK },
  amber: {
    bg: '#FFF6E2',
    border: '#F3DFAE',
    text: '#6B4300',
    strong: '#4D3000',
  },
  red: { bg: '#FDECEB', border: '#F6CBC8', text: '#7A1F1A', strong: '#5C1410' },
} as const;

export const Callout = ({
  tone = 'neutral',
  title,
  children,
  last,
}: {
  tone?: keyof typeof TONES;
  /** Bold lead-in sentence. */
  title?: React.ReactNode;
  children?: React.ReactNode;
  /** Drops the bottom margin when the callout ends a section. */
  last?: boolean;
}) => {
  const t = TONES[tone];
  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      width="100%"
      style={{ margin: last ? 0 : '0 0 18px', borderCollapse: 'separate' }}
    >
      <tbody>
        <tr>
          <td
            style={{
              padding: '14px 16px',
              backgroundColor: t.bg,
              border: `1px solid ${t.border}`,
              borderRadius: 10,
              fontSize: 14.5,
              lineHeight: '1.6',
              color: t.text,
              whiteSpace: 'pre-line',
            }}
          >
            {title ? (
              <b style={{ color: t.strong, fontWeight: 600 }}>{title}</b>
            ) : null}
            {title && children ? ' ' : null}
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
};
