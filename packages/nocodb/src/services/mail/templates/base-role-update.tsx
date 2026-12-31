import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  Button,
  ButtonRow,
  ContentWrapper,
  Footer,
  Heading,
  Kicker,
  roleAbility,
  RoleChange,
  roleChangeHeading,
  roleTitle,
  RootWrapper,
  Section,
  Strong,
  Text,
} from '~/services/mail/templates/components';

interface BaseRoleUpdateTemplateProps {
  baseTitle: string;
  oldRole: string;
  newRole: string;
  name: string;
  email: string;
  link: string;
  branding?: WhiteLabelConfig | null;
}

export const BaseRoleUpdate = ({
  baseTitle,
  email,
  link,
  oldRole,
  newRole,
  name,
  branding,
}: BaseRoleUpdateTemplateProps) => {
  const heading = roleChangeHeading(newRole, baseTitle);
  return (
    <RootWrapper branding={branding} preview={`${heading}.`}>
      <ContentWrapper branding={branding}>
        <Section>
          <Kicker>Access changed</Kicker>
          <Heading>{heading}</Heading>
          <Text>
            <Strong>{name}</Strong> ({email}) changed your role in this base.
          </Text>
          <RoleChange
            from={roleTitle(oldRole)}
            to={roleTitle(newRole)}
            ability={roleAbility(newRole, 'base')}
          />
          <ButtonRow>
            <Button href={link}>Open base</Button>
          </ButtonRow>
        </Section>
        <Footer variant="transactional" branding={branding} />
      </ContentWrapper>
    </RootWrapper>
  );
};

BaseRoleUpdate.PreviewProps = {
  baseTitle: 'Sales CRM',
  oldRole: 'creator',
  newRole: 'editor',
  name: 'John Doe',
  email: 'johndoe@example.com',
  link: 'https://app.nocodb.com',
};

export default BaseRoleUpdate;
