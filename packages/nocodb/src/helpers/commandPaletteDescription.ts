export const CMD_PALETTE_DESCRIPTION_MAX = 300;

export function trimCmdPaletteDescription(
  text?: string | null,
): string | undefined {
  const collapsed = text?.replace(/\s+/g, ' ').trim();
  if (!collapsed) return undefined;
  return collapsed.slice(0, CMD_PALETTE_DESCRIPTION_MAX);
}
