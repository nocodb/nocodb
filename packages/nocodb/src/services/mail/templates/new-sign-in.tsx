import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  Button,
  ButtonRow,
  ContentWrapper,
  Footer,
  Heading,
  KeyValue,
  Kicker,
  resolveProductName,
  RootWrapper,
  Section,
  Strong,
  Text,
} from '~/services/mail/templates/components';

interface NewSignInTemplateProps {
  email: string;
  /** e.g. "Chrome on macOS", "NocoDB app on iOS". */
  device: string;
  ip?: string;
  signedInAt: string;
  /** The account's devices page, where others can be signed out. */
  securityUrl?: string;
  branding?: WhiteLabelConfig | null;
}

export const NewSignIn = ({
  email,
  device,
  ip,
  signedInAt,
  securityUrl,
  branding,
}: NewSignInTemplateProps) => (
  <RootWrapper
    branding={branding}
    preview={`${device} just signed in to your ${resolveProductName(
      branding,
    )} account.`}
  >
    <ContentWrapper branding={branding}>
      <Section>
        <Kicker tone="red">Security</Kicker>
        <Heading>New sign-in to your account</Heading>
        <Text>
          Your {resolveProductName(branding)} account <Strong>{email}</Strong>{' '}
          was signed in on a new device.
        </Text>
        <KeyValue
          rows={[
            { label: 'Device', value: device },
            { label: 'Time', value: signedInAt },
            { label: 'IP address', value: ip, mono: true },
          ]}
        />
        <Text>If this was you, there's nothing to do.</Text>
        <Text last={!securityUrl}>
          If it wasn't, change your password now and sign out of any device you
          don't recognize.
        </Text>
        {securityUrl ? (
          <ButtonRow>
            <Button href={securityUrl}>Review your devices</Button>
          </ButtonRow>
        ) : null}
      </Section>
      <Footer variant="transactional" branding={branding} />
    </ContentWrapper>
  </RootWrapper>
);

NewSignIn.PreviewProps = {
  email: 'janedoe@example.com',
  device: 'Chrome on macOS',
  ip: '203.0.113.24',
  signedInAt: 'Dec 26, 2026, 09:41 UTC',
  securityUrl: 'https://app.nocodb.com/account/security',
};

export default NewSignIn;
