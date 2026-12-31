import * as React from 'react';
import { INK, INK3, LINE } from '~/services/mail/templates/components/tokens';
import {
  DEFAULT_WORKSPACE_COLOR,
  isColorDark,
  workspaceInitials,
} from '~/services/mail/templates/components/workspaceAvatar';
import { NC_EMAIL_ASSETS_BASE_URL } from '~/constants';

/** Bordered card naming a workspace (initial tile) or a base (the app's base icon). */
export const WorkspaceCard = ({
  title,
  subtitle,
  initial,
  base,
  color,
  emoji,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  initial?: string;
  base?: boolean;
  /** Tile colour, as workspaceAvatar() gives it. */
  color?: string;
  /** The workspace's emoji icon; replaces the initials on a light tile. */
  emoji?: string;
}) => {
  const letters =
    initial?.toUpperCase() ??
    workspaceInitials(typeof title === 'string' ? title : '');
  const bg = emoji ? '#F4F4F5' : color || DEFAULT_WORKSPACE_COLOR;
  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      width="100%"
      style={{ margin: '4px 0 6px', borderCollapse: 'separate' }}
    >
      <tbody>
        <tr>
          <td
            style={{
              padding: 16,
              border: `1px solid ${LINE}`,
              borderRadius: 12,
            }}
          >
            <table
              role="presentation"
              cellPadding={0}
              cellSpacing={0}
              border={0}
            >
              <tbody>
                <tr>
                  {base ? (
                    <td
                      width={48}
                      height={48}
                      align="center"
                      valign="middle"
                      data-skip-in-text="true"
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 12,
                        backgroundColor: '#E9F8FF',
                      }}
                    >
                      <img
                        src={`${NC_EMAIL_ASSETS_BASE_URL}/icons/base.png`}
                        alt=""
                        width={28}
                        height={28}
                        style={{
                          display: 'block',
                          margin: '0 auto',
                          border: 0,
                        }}
                      />
                    </td>
                  ) : (
                    <td
                      width={48}
                      height={48}
                      align="center"
                      valign="middle"
                      data-skip-in-text="true"
                      className="nc-ws-tile"
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 10,
                        backgroundColor: bg,
                        color: isColorDark(bg) ? '#ffffff' : '#101015',
                        fontSize: emoji ? 24 : 18,
                        fontWeight: 600,
                        lineHeight: '48px',
                      }}
                    >
                      {emoji || letters || ' '}
                    </td>
                  )}
                  <td valign="middle" style={{ paddingLeft: 14 }}>
                    <div
                      style={{
                        color: INK,
                        fontWeight: 600,
                        fontSize: 15.5,
                        lineHeight: '1.4',
                        wordBreak: 'break-word',
                      }}
                    >
                      {title}
                    </div>
                    {subtitle ? (
                      <div
                        style={{
                          color: INK3,
                          fontSize: 13.5,
                          lineHeight: '1.5',
                        }}
                      >
                        {subtitle}
                      </div>
                    ) : null}
                  </td>
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  );
};
