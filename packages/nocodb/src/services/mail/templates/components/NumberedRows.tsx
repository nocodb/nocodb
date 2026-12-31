import * as React from 'react';
import tinycolor from 'tinycolor2';
import {
  HAIRLINE_BOTTOM,
  INK,
  INK2,
  useBrandColors,
} from '~/services/mail/templates/components/tokens';

export interface NumberedRowItem {
  title: React.ReactNode;
  body?: React.ReactNode;
  /** Makes the title a link with a trailing arrow. */
  href?: string;
}

/** Numbered badge in the brand colour, bold item, muted line. */
export const NumberedRows = ({
  items,
  start = 1,
}: {
  items: NumberedRowItem[];
  start?: number;
}) => {
  const { cta } = useBrandColors();
  // Solid tint, not alpha: dark-mode clients drop transparency unevenly.
  const tint = tinycolor.mix(cta, '#ffffff', 88).toHexString();
  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      width="100%"
      style={{ marginTop: 6 }}
    >
      <tbody>
        {items.map((item, i) => (
          <tr key={i}>
            <td
              valign="top"
              width={44}
              style={{
                width: 44,
                padding: '14px 0',
                ...HAIRLINE_BOTTOM,
              }}
            >
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  backgroundColor: tint,
                  color: cta,
                  fontSize: 13,
                  fontWeight: 700,
                  lineHeight: '28px',
                  textAlign: 'center',
                }}
              >
                {start + i}
              </div>
            </td>
            <td valign="top" style={{ padding: '14px 0', ...HAIRLINE_BOTTOM }}>
              <div
                style={{
                  fontSize: 16,
                  lineHeight: '28px',
                  fontWeight: 600,
                  color: INK,
                }}
              >
                {item.href ? (
                  <a
                    href={item.href}
                    style={{ color: cta, textDecoration: 'none' }}
                  >
                    {item.title}&nbsp;→
                  </a>
                ) : (
                  item.title
                )}
              </div>
              {item.body ? (
                <div style={{ fontSize: 14.5, lineHeight: '1.6', color: INK2 }}>
                  {item.body}
                </div>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};
