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
  RootWrapper,
  Section,
  Strong,
  Text,
} from '~/services/mail/templates/components';

interface PasswordResetTemplateProps {
  email: string;
  link: string;
  branding?: WhiteLabelConfig | null;
}

export const PasswordReset = ({
  email,
  link,
  branding,
}: PasswordResetTemplateProps) => (
  <RootWrapper
    branding={branding}
    preview="Use the link inside to choose a new password."
  >
    <ContentWrapper branding={branding}>
      <Section>
        <Kicker>Security</Kicker>
        <Heading>Reset your password</Heading>
        <Text last>
          Someone asked to reset the password for <Strong>{email}</Strong>.
          Choose a new one with the button below.
        </Text>
        <ButtonRow>
          <Button href={link}>Reset password</Button>
        </ButtonRow>
        <Muted>
          If you didn't ask for this, you can ignore this email. Your password
          stays the same.
        </Muted>
      </Section>
      <Footer variant="transactional" branding={branding} />
    </ContentWrapper>
  </RootWrapper>
);

PasswordReset.PreviewProps = {
  email: 'janedoe@example.com',
  link: 'https://nocodb.com',
};

export default PasswordReset;
