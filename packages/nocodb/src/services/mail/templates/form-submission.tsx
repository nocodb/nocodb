import { Img } from '@react-email/components';
import * as React from 'react';
import { UITypes } from 'nocodb-sdk';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  ContentWrapper,
  Footer,
  getFieldIconUrl,
  Heading,
  Kicker,
  Label,
  RootWrapper,
  Section,
  Strong,
  Text,
} from '~/services/mail/templates/components';
import { INK, INK2, LINE } from '~/services/mail/templates/components/tokens';

interface FormSubmissionTemplateProps {
  formTitle: string;
  tableTitle: string;
  baseTitle: string;
  submissionData: Array<{
    parsedValue?: any;
    columnTitle: string;
    uidt: UITypes | string;
  }>;
  branding?: WhiteLabelConfig | null;
  /** The submitter's own copy: no table or base names, which they may not have access to */
  submitterCopy?: boolean;
}

const Field = ({
  title,
  uidt,
  value,
}: {
  title: string;
  uidt: UITypes | string;
  value: any;
}) => (
  <table
    role="presentation"
    cellPadding={0}
    cellSpacing={0}
    border={0}
    width="100%"
    style={{ marginTop: 18, borderCollapse: 'separate' }}
  >
    <tbody>
      <tr>
        <td style={{ paddingBottom: 6 }}>
          <Img
            src={getFieldIconUrl(uidt)}
            width={14}
            height={14}
            alt=""
            style={{ display: 'inline-block', verticalAlign: 'middle' }}
          />
          <span
            style={{
              marginLeft: 6,
              fontSize: 13,
              color: INK2,
              verticalAlign: 'middle',
              whiteSpace: 'pre-wrap',
            }}
          >
            {title}
          </span>
        </td>
      </tr>
      <tr>
        <td
          style={{
            padding: '10px 14px',
            border: `1px solid ${LINE}`,
            borderRadius: 8,
            fontSize: 14.5,
            lineHeight: '20px',
            minHeight: 20,
            color: INK,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {value === null || value === undefined || value === ''
            ? '\u00a0'
            : typeof value === 'boolean'
            ? String(value)
            : value}
        </td>
      </tr>
    </tbody>
  </table>
);

const FormSubmission = ({
  formTitle,
  baseTitle,
  tableTitle,
  submissionData,
  branding,
  submitterCopy,
}: FormSubmissionTemplateProps) => (
  <RootWrapper
    branding={branding}
    preview={
      submitterCopy
        ? `Here is a copy of your response to ${formTitle}.`
        : `New response to ${formTitle}.`
    }
  >
    <ContentWrapper branding={branding}>
      <Section>
        <Kicker>Form response</Kicker>
        <Heading>
          {submitterCopy
            ? `Thanks for responding to ${formTitle}`
            : `New response to ${formTitle}`}
        </Heading>
        {submitterCopy ? (
          <Text last>
            We received your response. Here is a copy for your records.
          </Text>
        ) : (
          <Text last>
            Someone submitted the form, and a new record was added to{' '}
            <Strong>{tableTitle}</Strong> in <Strong>{baseTitle}</Strong>.
          </Text>
        )}
      </Section>
      <Section>
        <Label>{submitterCopy ? 'Your response' : 'The response'}</Label>
        {submissionData.map((s) => (
          <Field
            key={s.columnTitle}
            title={s.columnTitle}
            uidt={s.uidt}
            value={s.parsedValue}
          />
        ))}
      </Section>
      <Footer variant="transactional" branding={branding} />
    </ContentWrapper>
  </RootWrapper>
);

FormSubmission.PreviewProps = {
  formTitle: 'Log a deal',
  tableTitle: 'Deals',
  baseTitle: 'Sales CRM',
  submissionData: [
    {
      parsedValue: '$344',
      uidt: UITypes.Currency,
      columnTitle: 'Currency',
    },
    {
      parsedValue: 'Checked',
      uidt: UITypes.Checkbox,
      columnTitle: 'Checkbox',
    },
  ],
};

export default FormSubmission;
