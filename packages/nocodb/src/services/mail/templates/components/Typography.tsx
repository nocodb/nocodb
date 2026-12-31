import * as React from 'react';
import {
  AMBER,
  INK,
  INK2,
  INK3,
  MONO,
  RED,
  useBrandColors,
} from '~/services/mail/templates/components/tokens';

type Children = { children: React.ReactNode };

/** Small square + mono uppercase label above the title. */
export const Kicker = ({
  children,
  tone = 'brand',
}: Children & { tone?: 'brand' | 'red' | 'amber' }) => {
  const { cta } = useBrandColors();
  const color = tone === 'red' ? RED : tone === 'amber' ? AMBER : cta;
  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ marginBottom: 14 }}
    >
      <tbody>
        <tr>
          <td
            valign="middle"
            data-skip-in-text="true"
            style={{ width: 6, paddingRight: 8 }}
          >
            <div
              style={{
                width: 6,
                height: 6,
                backgroundColor: color,
                fontSize: 0,
                lineHeight: 0,
              }}
            >
              &nbsp;
            </div>
          </td>
          <td
            valign="middle"
            style={{
              fontFamily: MONO,
              fontSize: 12,
              lineHeight: '16px',
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: INK2,
            }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
};

export const Heading = ({ children }: Children) => (
  <h1
    className="nc-title"
    style={{
      margin: '0 0 14px',
      fontSize: 30,
      lineHeight: '1.15',
      letterSpacing: '-0.025em',
      fontWeight: 600,
      color: INK,
    }}
  >
    {children}
  </h1>
);

export const Subheading = ({ children }: Children) => (
  <h2
    style={{
      margin: '0 0 8px',
      fontSize: 19,
      lineHeight: '1.3',
      letterSpacing: '-0.01em',
      fontWeight: 600,
      color: INK,
    }}
  >
    {children}
  </h2>
);

export const Text = ({
  children,
  last,
}: Children & {
  /** Drops the bottom margin on the last paragraph of a section. */
  last?: boolean;
}) => (
  <p
    style={{
      margin: last ? 0 : '0 0 14px',
      fontSize: 15.5,
      lineHeight: '1.62',
      color: INK2,
    }}
  >
    {children}
  </p>
);

export const Strong = ({ children }: Children) => (
  <b style={{ color: INK, fontWeight: 600 }}>{children}</b>
);

/** Small grey note under a button or table. */
export const Muted = ({ children }: Children) => (
  <p
    style={{
      margin: '14px 0 0',
      fontSize: 13,
      lineHeight: '1.6',
      color: INK3,
    }}
  >
    {children}
  </p>
);

/** Mono uppercase label above a list or table. */
export const Label = ({ children }: Children) => (
  <p
    style={{
      margin: '0 0 10px',
      fontFamily: MONO,
      fontSize: 12,
      lineHeight: '16px',
      letterSpacing: '0.04em',
      textTransform: 'uppercase',
      color: INK3,
    }}
  >
    {children}
  </p>
);

export const TextLink = ({ href, children }: Children & { href: string }) => {
  const { cta } = useBrandColors();
  return (
    <a
      href={href}
      style={{ color: cta, textDecoration: 'none', fontWeight: 500 }}
    >
      {children}
    </a>
  );
};
