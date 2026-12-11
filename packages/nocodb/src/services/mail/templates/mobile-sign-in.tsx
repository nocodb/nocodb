import {
  Body,
  Head,
  Heading,
  Html,
  Preview,
  Section,
  Text,
} from '@react-email/components';
import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  ContentWrapper,
  Footer,
  RootWrapper,
} from '~/services/mail/templates/components';
import { resolveProductName } from '~/services/mail/templates/components/productName';

interface MobileSignInTemplateProps {
  email: string;
  branding?: WhiteLabelConfig | null;
}

export const MobileSignIn = ({
  email,
  branding,
}: MobileSignInTemplateProps) => (
  <Html>
    <RootWrapper branding={branding}>
      <Head />
      <Preview>New sign-in on the mobile app</Preview>
      <Body className="bg-white">
        <ContentWrapper branding={branding}>
          <Heading className="text-gray-900 text-center font-bold m-auto text-xl md:text-2xl">
            New sign-in on the mobile app
          </Heading>
          <Section className="py-6 mx-auto font-bold text-center text-gray-900 text-base">
            {email}
          </Section>
          <Text className="text-gray-600 text-center text-sm !mt-0 !mb-6">
            A mobile device just signed in to your{' '}
            {resolveProductName(branding)} account. If this wasn’t you, use
            “Sign out of other devices” in your account settings and change your
            password.
          </Text>
        </ContentWrapper>
        <Footer branding={branding} />
      </Body>
    </RootWrapper>
  </Html>
);

MobileSignIn.PreviewProps = {
  email: 'janedoe@nocodb.com',
};

export default MobileSignIn;
