import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  article,
  Button,
  ButtonRow,
  ContentWrapper,
  Footer,
  Heading,
  Kicker,
  Muted,
  resolveProductName,
  roleAbility,
  roleTitle,
  RootWrapper,
  Section,
  Strong,
  Text,
  WorkspaceCard,
} from '~/services/mail/templates/components';

interface BaseInviteTemplateProps {
  baseTitle: string;
  name: string;
  email: string;
  link: string;
  /** RoleLabels slug of the role they'll have, e.g. 'editor'. */
  role?: string;
  branding?: WhiteLabelConfig | null;
}

export const BaseInvite = ({
  baseTitle,
  name,
  email,
  link,
  role,
  branding,
}: BaseInviteTemplateProps) => {
  const product = resolveProductName(branding);
  const title = roleTitle(role);
  const ability = roleAbility(role, 'base');
  return (
    <RootWrapper
      branding={branding}
      preview={`${name} invited you to collaborate on ${product}.`}
    >
      <ContentWrapper branding={branding}>
        <Section>
          <Kicker>Invitation</Kicker>
          <Heading>
            Join {baseTitle} on {product}
          </Heading>
          <Text>
            <Strong>{name}</Strong> ({email}) invited you to this base
            {title ? (
              <>
                {' '}
                as {article(title)} <Strong>{title}</Strong>
              </>
            ) : null}
            .{ability ? ` ${ability}` : ''}
          </Text>
          <WorkspaceCard base title={baseTitle} subtitle="Base" />
          <ButtonRow>
            <Button href={link}>Accept invite</Button>
          </ButtonRow>
          <Muted>
            If you weren't expecting this invite, you can ignore this email.
          </Muted>
        </Section>
        <Footer variant="transactional" branding={branding} />
      </ContentWrapper>
    </RootWrapper>
  );
};

BaseInvite.PreviewProps = {
  baseTitle: 'Sales CRM',
  name: 'John Doe',
  email: 'johndoe@example.com',
  link: 'https://app.nocodb.com',
  role: 'editor',
};

export default BaseInvite;
