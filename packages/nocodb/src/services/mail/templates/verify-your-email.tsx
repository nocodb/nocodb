import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  Button,
  ButtonRow,
  ContentWrapper,
  Footer,
  Heading,
  Kicker,
  RootWrapper,
  Section,
  Strong,
  Text,
} from '~/services/mail/templates/components';

interface VerifyYourEmailTemplateProps {
  email: string;
  link: string;
  branding?: WhiteLabelConfig | null;
}

export const VerifyYourEmail = ({
  email,
  link,
  branding,
}: VerifyYourEmailTemplateProps) => (
  <RootWrapper
    branding={branding}
    preview="Confirm your email address to finish signing up."
  >
    <ContentWrapper branding={branding}>
      <Section>
        <Kicker>Verify your email</Kicker>
        <Heading>Confirm your email address</Heading>
        <Text last>
          Verify <Strong>{email}</Strong> to complete the sign-up process.
        </Text>
        <ButtonRow>
          <Button href={link}>Verify email</Button>
        </ButtonRow>
      </Section>
      <Footer variant="transactional" branding={branding} />
    </ContentWrapper>
  </RootWrapper>
);

VerifyYourEmail.PreviewProps = {
  email: 'janedoe@gmail.com',
  link: 'https://nocodb.com',
};

export default VerifyYourEmail;
