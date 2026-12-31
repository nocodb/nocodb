import * as React from 'react';
import {
  AMBER,
  INK3,
  LINE,
  MONO,
  RED,
  SUNKEN,
  useBrandColors,
} from '~/services/mail/templates/components/tokens';

/** A bar (two table cells, so Outlook draws it) with up to three mono labels. */
export const Progress = ({
  percent,
  labels = [],
  tone = 'brand',
}: {
  percent: number;
  labels?: string[];
  tone?: 'brand' | 'red' | 'amber';
}) => {
  const { cta } = useBrandColors();
  const fill = tone === 'red' ? RED : tone === 'amber' ? AMBER : cta;
  // NaN (a missing count) would drop both cells and leave an empty row.
  const p = Math.max(0, Math.min(100, Math.round(percent) || 0));
  const align = (i: number) =>
    labels.length === 1
      ? 'left'
      : i === 0
      ? 'left'
      : i === labels.length - 1
      ? 'right'
      : 'center';
  return (
    <>
      <table
        role="presentation"
        cellPadding={0}
        cellSpacing={0}
        border={0}
        width="100%"
        data-skip-in-text="true"
        style={{
          margin: '10px 0 6px',
          borderCollapse: 'separate',
          border: `1px solid ${LINE}`,
          borderRadius: 99,
          backgroundColor: SUNKEN,
        }}
      >
        <tbody>
          <tr>
            {p > 0 ? (
              <td
                width={`${p}%`}
                style={{
                  height: 8,
                  backgroundColor: fill,
                  borderRadius: 99,
                  fontSize: 0,
                  lineHeight: 0,
                }}
              >
                &nbsp;
              </td>
            ) : null}
            {p < 100 ? (
              <td style={{ height: 8, fontSize: 0, lineHeight: 0 }}>&nbsp;</td>
            ) : null}
          </tr>
        </tbody>
      </table>
      {labels.length ? (
        <table
          role="presentation"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          width="100%"
        >
          <tbody>
            <tr>
              {labels.map((l, i) => (
                <td
                  key={i}
                  align={align(i)}
                  style={{
                    fontFamily: MONO,
                    fontSize: 12,
                    lineHeight: '16px',
                    color: INK3,
                  }}
                >
                  {l}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      ) : null}
    </>
  );
};
