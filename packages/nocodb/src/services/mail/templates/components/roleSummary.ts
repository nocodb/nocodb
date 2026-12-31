import { roleTitle } from '~/services/mail/templates/components/roleTitle';

/** Where a role applies: a base, a workspace, the instance/organization, or a team. */
export type RoleScope = 'base' | 'workspace' | 'org' | 'team';

// Accepts a RoleLabels slug ('editor', 'noaccess', 'orgCreator') or a title ('No access').
const key = (role?: string | null) =>
  (role ?? '').toLowerCase().replace(/[^a-z]/g, '');

/** 'an' for 'Editor', 'a' for 'Creator'. */
export const article = (title: string) =>
  /^[aeiou]/i.test(title) ? 'an' : 'a';

/** 'an Editor', 'a Creator'. */
export const withArticle = (title: string) => `${article(title)} ${title}`;

/** One accurate line on what the role allows. Empty for a role we don't describe. */
export const roleAbility = (
  role: string | null | undefined,
  scope: RoleScope,
) => {
  const k = key(role);
  if (scope === 'team') {
    if (k === 'owner')
      return "Team owners can add and remove the team's members.";
    if (k === 'member')
      return 'Members get the access the team has been given.';
    return '';
  }
  if (scope === 'org') {
    if (k === 'superadmin')
      return 'Super admins can manage every user and setting of this instance.';
    if (k === 'orgadmin')
      return "Admins can manage the organization's members and settings.";
    if (k === 'creator' || k === 'orgcreator')
      return 'Creators can create new bases and invite people to them.';
    if (k === 'viewer' || k === 'orgviewer')
      return "Viewers can open the bases they are invited to, but can't create new ones.";
    return '';
  }
  switch (k) {
    case 'owner':
      return `Owners have full control of the ${scope}, including its members and settings.`;
    case 'creator':
      return 'Creators can edit records and also change tables, fields and views.';
    case 'editor':
      return 'Editors can add, edit and delete records.';
    case 'commenter':
      return 'Commenters can view records and add comments.';
    case 'viewer':
      return "Viewers can view records but can't change them.";
    case 'noaccess':
      return scope === 'workspace'
        ? 'You can still open the bases you were added to directly.'
        : 'You can no longer open this base.';
    case 'inherit':
      return 'Your access now follows your workspace role.';
    default:
      return '';
  }
};

/** Heading/subject for a role change: "You're now an Editor in Sales CRM". */
export const roleChangeHeading = (
  role: string | null | undefined,
  place: string,
  who = 'You',
) => {
  const k = key(role);
  const are = who === 'You' ? "You're" : `${who} is`;
  if (k === 'noaccess')
    return `${
      who === 'You' ? 'You no longer have' : `${who} no longer has`
    } access to ${place}`;
  if (k === 'inherit') return `${are} now on the workspace role in ${place}`;
  return `${are} now ${withArticle(roleTitle(role) || 'member')} in ${place}`;
};
