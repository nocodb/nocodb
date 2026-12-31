import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  Button,
  ButtonRow,
  ContentWrapper,
  Footer,
  Heading,
  Kicker,
  Muted,
  resolveProductName,
  RootWrapper,
  Section,
  Strong,
  Text,
} from '~/services/mail/templates/components';

interface OrganizationInviteTemplateProps {
  name: string;
  email: string;
  link: string;
  branding?: WhiteLabelConfig | null;
}

export const OrganizationInvite = ({
  name,
  email,
  link,
  branding,
}: OrganizationInviteTemplateProps) => {
  const product = resolveProductName(branding);
  return (
    <RootWrapper
      branding={branding}
      preview={`${name} invited you to collaborate on ${product}.`}
    >
      <ContentWrapper branding={branding}>
        <Section>
          <Kicker>Invitation</Kicker>
          <Heading>Join {product}</Heading>
          <Text last>
            <Strong>{name}</Strong> ({email}) invited you to collaborate with
            them. Accept to set up your account.
          </Text>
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

OrganizationInvite.PreviewProps = {
  name: 'John Doe',
  email: 'johndoe@gmail.com',
  link: 'https://nocodb.com',
};

export default OrganizationInvite;
