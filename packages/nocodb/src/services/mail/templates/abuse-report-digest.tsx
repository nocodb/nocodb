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
  plural,
  RootWrapper,
  Section,
  Text,
} from '~/services/mail/templates/components';

interface AbuseReportDigestTemplateProps {
  held: number;
  /** The admin page's abuse reports tab. */
  reviewUrl?: string;
  branding?: WhiteLabelConfig | null;
}

export const AbuseReportDigest = ({
  held,
  reviewUrl,
  branding,
}: AbuseReportDigestTemplateProps) => {
  const reports = plural(held, 'abuse report');
  return (
    <RootWrapper
      branding={branding}
      preview={`${reports} came in during the last hour and ${
        held === 1 ? 'is' : 'are'
      } waiting for review.`}
    >
      <ContentWrapper branding={branding}>
        <Section>
          <Kicker tone="red">Abuse reports</Kicker>
          <Heading>{reports} waiting for review</Heading>
          <Text>
            Reports came in faster than usual in the last hour, so we stopped
            sending an email for each one.{' '}
            {held === 1 ? 'This one was' : `These ${held} were`} saved without
            an email of {held === 1 ? 'its' : 'their'} own.
          </Text>
          <Text last={!reviewUrl}>
            A burst like this often means one public page is being reported
            again and again. Check the reports and turn off the public link of
            any page that is abusive.
          </Text>
          {reviewUrl ? (
            <ButtonRow>
              <Button href={reviewUrl}>Review abuse reports</Button>
            </ButtonRow>
          ) : null}
          <Muted>
            An email for each new report resumes next hour. The hourly limit is
            set by NC_ABUSE_REPORT_NOTIFY_LIMIT.
          </Muted>
        </Section>
        <Footer variant="transactional" branding={branding} />
      </ContentWrapper>
    </RootWrapper>
  );
};

AbuseReportDigest.PreviewProps = {
  held: 12,
  reviewUrl: 'https://nocodb.example.com/admin?tab=abuse-reports',
};

export default AbuseReportDigest;
