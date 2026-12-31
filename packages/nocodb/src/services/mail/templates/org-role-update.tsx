import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  Button,
  ButtonRow,
  ContentWrapper,
  Footer,
  Heading,
  Kicker,
  resolveProductName,
  roleAbility,
  RoleChange,
  roleChangeHeading,
  roleTitle,
  RootWrapper,
  Section,
  Strong,
  Text,
} from '~/services/mail/templates/components';

interface OrganizationRoleUpdateTemplateProps {
  oldRole: string;
  newRole: string;
  name: string;
  email: string;
  link: string;
  branding?: WhiteLabelConfig | null;
}

export const OrganizationRoleUpdate = ({
  oldRole,
  newRole,
  email,
  name,
  link,
  branding,
}: OrganizationRoleUpdateTemplateProps) => {
  const product = resolveProductName(branding);
  const heading = roleChangeHeading(newRole, product);
  return (
    <RootWrapper branding={branding} preview={`${heading}.`}>
      <ContentWrapper branding={branding}>
        <Section>
          <Kicker>Access changed</Kicker>
          <Heading>{heading}</Heading>
          <Text>
            <Strong>{name}</Strong> ({email}) changed your account role.
          </Text>
          <RoleChange
            from={roleTitle(oldRole)}
            to={roleTitle(newRole)}
            ability={roleAbility(newRole, 'org')}
          />
          <ButtonRow>
            <Button href={link}>Go to {product}</Button>
          </ButtonRow>
        </Section>
        <Footer variant="transactional" branding={branding} />
      </ContentWrapper>
    </RootWrapper>
  );
};

OrganizationRoleUpdate.PreviewProps = {
  newRole: 'creator',
  oldRole: 'viewer',
  email: 'janedoe@example.com',
  name: 'Jane Doe',
  link: 'https://nocodb.com',
};

export default OrganizationRoleUpdate;
