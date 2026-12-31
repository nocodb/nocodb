// RoleLabels slugs ('editor', 'noaccess', 'superAdmin') as reader-facing text.
export const roleTitle = (role?: string | null): string => {
  if (!role) return '';
  if (role === 'noaccess') return 'No access';
  // Unmapped raw roles fall through as 'workspace-level-foo' or 'snake_case'.
  const words = role
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
