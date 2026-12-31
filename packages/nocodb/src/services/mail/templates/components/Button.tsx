import { Button as EmailButton } from '@react-email/components';
import * as React from 'react';
import {
  INK,
  LINE,
  useBrandColors,
} from '~/services/mail/templates/components/tokens';

type Children = { children: React.ReactNode };

/** The one primary action of an email. Padding survives Outlook via react-email's mso hack. */
export const Button = ({ href, children }: Children & { href: string }) => {
  const { cta, ring } = useBrandColors();
  return (
    <EmailButton
      href={href}
      className="nc-btn"
      style={{
        display: 'inline-block',
        backgroundColor: cta,
        borderRadius: 8,
        // nocodb.com's primary button; clients without box-shadow show it flat.
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.2), 0 0 0 1px ${ring}, 0 1px 2px rgba(23,22,80,0.35), 0 2px 4px rgba(23,22,80,0.15)`,
        color: '#ffffff',
        fontSize: 15,
        lineHeight: '20px',
        fontWeight: 500,
        padding: '12px 18px',
        textDecoration: 'none',
      }}
    >
      {children}
    </EmailButton>
  );
};

/** Underlined secondary action that sits beside the primary button. */
export const LinkButton = ({ href, children }: Children & { href: string }) => (
  <a
    href={href}
    style={{
      color: INK,
      fontSize: 14.5,
      lineHeight: '20px',
      textDecoration: 'underline',
      textDecorationColor: LINE,
      textUnderlineOffset: 4,
    }}
  >
    {children}
  </a>
);

/** Lays out a Button and an optional LinkButton; stacks full-width on mobile. */
export const ButtonRow = ({
  children,
  first,
}: Children & {
  /** Drops the top margin when the row opens a section. */
  first?: boolean;
}) => {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      className="nc-btns"
      style={{ marginTop: first ? 0 : 22 }}
    >
      <tbody>
        <tr>
          {items.map((child, i) => (
            <td
              key={i}
              className="nc-btn-cell"
              valign="middle"
              style={{ paddingLeft: i ? 18 : 0 }}
            >
              {child}
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
};
