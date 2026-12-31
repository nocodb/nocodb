import * as React from 'react';
import {
  HAIRLINE_TOP,
  SUNKEN,
} from '~/services/mail/templates/components/tokens';

const table = {
  role: 'presentation',
  cellPadding: 0,
  cellSpacing: 0,
  border: 0,
  width: '100%',
} as const;

/** A full-width band of the card. Each one draws the hairline above it. */
export const Section = ({
  children,
  sunken,
}: {
  children: React.ReactNode;
  sunken?: boolean;
}) => (
  <table {...table}>
    <tbody>
      <tr>
        <td
          className="nc-sec"
          style={{
            padding: '36px 40px',
            ...HAIRLINE_TOP,
            backgroundColor: sunken ? SUNKEN : undefined,
          }}
        >
          {children}
        </td>
      </tr>
    </tbody>
  </table>
);

/** A hairline inside a section. */
export const Divider = ({ spacing = 22 }: { spacing?: number }) => (
  <table {...table} style={{ margin: `${spacing}px 0` }}>
    <tbody>
      <tr>
        <td
          style={{
            ...HAIRLINE_TOP,
            fontSize: 0,
            lineHeight: 0,
            height: 1,
          }}
        >
          &nbsp;
        </td>
      </tr>
    </tbody>
  </table>
);
