// Mirrors nc-gui's WorkspaceIcon: colour, initials and emoji of a workspace tile.

// nc-gui utils/colorsUtils.ts designSystem.light (active entries), in order.
const PALETTE = [
  '#3366FF',
  '#2952CC',
  '#1F3D99',
  '#142966',
  '#0A1433',
  '#4A5268',
  '#374151',
  '#1F293A',
  '#101015',
  '#E8463C',
  '#CB3F36',
  '#B23830',
  '#7D2721',
  '#FC3AC6',
  '#CA2E9E',
  '#972377',
  '#65174F',
  '#320C28',
  '#FA8231',
  '#E1752C',
  '#C86827',
  '#964E1D',
  '#4B270F',
  '#7D26CD',
  '#641EA4',
  '#4B177B',
  '#320F52',
  '#190829',
  '#36BFFF',
  '#2B99CC',
  '#207399',
  '#164C66',
  '#0B2633',
  '#ca982e',
  '#977223',
  '#654c17',
  '#32260c',
];

export const DEFAULT_WORKSPACE_COLOR = '#0A1433';

const stringToColor = (input: string) => {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = input.charCodeAt(i) + ((hash << 5) - hash);
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
};

const HEX = /^#[0-9a-f]{6}$/i;
const EMOJI = /\p{Extended_Pictographic}/u;

export const isColorDark = (hex: string) => {
  const h = hex.replace(/^#/, '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
};

/** getSafeInitials(title, 2, true): first letter of up to two words; all-emoji keeps one. */
export const workspaceInitials = (title?: string | null) => {
  const words = (title ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const chars = words.slice(0, 2).map((w) => Array.from(w)[0]);
  if (chars.length < 2) chars.push(...Array.from(words[0]).slice(1, 2));
  if (chars.length > 1 && chars.every((c) => EMOJI.test(c))) return chars[0];
  return chars.join('').toUpperCase();
};

/** Tile colour and emoji for a workspace row, as the app draws it. Uploaded images are skipped. */
export const workspaceAvatar = (
  workspace?: {
    id?: string;
    meta?: unknown;
  } | null,
): { color: string; emoji?: string } => {
  let meta = workspace?.meta as Record<string, unknown> | string | undefined;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = undefined;
    }
  }
  const m = (meta && typeof meta === 'object' ? meta : {}) as Record<
    string,
    unknown
  >;
  const color =
    typeof m.color === 'string' && HEX.test(m.color)
      ? m.color
      : workspace?.id
      ? stringToColor(workspace.id)
      : DEFAULT_WORKSPACE_COLOR;
  const emoji =
    m.iconType === 'EMOJI' && typeof m.icon === 'string' && EMOJI.test(m.icon)
      ? m.icon
      : undefined;
  return { color, emoji };
};
