import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  Callout,
  ContentWrapper,
  Footer,
  Heading,
  KeyValue,
  Kicker,
  Muted,
  RootWrapper,
  Section,
  Text,
} from '~/services/mail/templates/components';

interface AbuseReportTemplateProps {
  // All values arrive defanged and truncated — nothing here may render as a link.
  resourceType: string;
  resourceTitle: string;
  workspace: string;
  publicUrl: string;
  reason: string;
  reporter: string;
  description: string;
  reportedAt: string;
  ids: string;
  suppressed?: number;
  branding?: WhiteLabelConfig | null;
}

// Breaks inside a word only for the link; prose wraps at spaces.
const plain = (value: string, breakAll = false) => (
  <span
    style={{
      whiteSpace: 'pre-wrap',
      ...(breakAll
        ? { wordBreak: 'break-all' }
        : { wordBreak: 'break-word', overflowWrap: 'anywhere' }),
    }}
  >
    {value || '—'}
  </span>
);

export const AbuseReport = ({
  resourceType,
  resourceTitle,
  workspace,
  publicUrl,
  reason,
  reporter,
  description,
  reportedAt,
  ids,
  suppressed,
  branding,
}: AbuseReportTemplateProps) => (
  <RootWrapper
    branding={branding}
    preview={`A visitor reported a public ${resourceType}: ${reason}`}
  >
    <ContentWrapper branding={branding}>
      <Section>
        <Kicker tone="red">Abuse report</Kicker>
        <Heading>A public page was reported for abuse</Heading>
        <Text>
          A visitor reported a publicly shared {resourceType}. Review it and
          disable the public link if it is abusive.
        </Text>
        <KeyValue
          rows={[
            { label: 'Reported page', value: plain(resourceTitle) },
            { label: 'Workspace', value: plain(workspace) },
            { label: 'Public link', value: plain(publicUrl, true), mono: true },
            { label: 'Reason', value: plain(reason) },
            { label: 'Details', value: plain(description) },
            { label: 'Reported by', value: plain(reporter) },
            { label: 'Reported at', value: plain(reportedAt) },
            { label: 'Reference', value: plain(ids), mono: true },
          ]}
        />
        {suppressed ? (
          <Callout tone="amber">
            {suppressed} more {suppressed === 1 ? 'report' : 'reports'} arrived
            while notifications were paused for volume. They are stored and not
            listed here.
          </Callout>
        ) : null}
        <Muted>
          Links are shown in a non-clickable form ([.] for dots) because the
          reported page may be malicious. Inspect it in a private window, not
          while signed in.
        </Muted>
      </Section>
      <Footer variant="transactional" branding={branding} />
    </ContentWrapper>
  </RootWrapper>
);

AbuseReport.PreviewProps = {
  resourceType: 'form',
  resourceTitle: 'Account verification',
  workspace: 'Acme (ws_123)',
  publicUrl: 'hxxps://app[.]nocodb[.]com/nc/form/0b7f…',
  reason: 'Phishing / credential harvesting',
  reporter: 'Jane Doe <jane@example.com>',
  description:
    'This form pretends to be a bank login page and asks visitors for their password.',
  reportedAt: 'Oct 8, 2026, 12:00 UTC',
  ids: 'Report abr_123 · Resource vw_456 · Base p_789',
};

export default AbuseReport;
