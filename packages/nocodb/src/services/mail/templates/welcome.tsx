import * as React from 'react';
import tinycolor from 'tinycolor2';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  Button,
  ButtonRow,
  ContentWrapper,
  emailLink,
  Footer,
  Kicker,
  Label,
  resolveProductName,
  RootWrapper,
  Section,
  Text,
  Themed,
} from '~/services/mail/templates/components';
import {
  INK,
  INK2,
  LINE,
  useBrandColors,
} from '~/services/mail/templates/components/tokens';
import { NC_EMAIL_ASSETS_BASE_URL } from '~/constants';

interface WelcomeTemplateProps {
  email: string;
  link: string;
  /** The user's display name, when they gave one. */
  name?: string;
  /** Cloud adds the automation step. */
  showAutomation?: boolean;
  /** CE has no workspaces. */
  workspaces?: boolean;
  branding?: WhiteLabelConfig | null;
}

const STEPS = [
  {
    icon: 'base',
    title: 'Create your first base',
    body: 'Start empty, or import a CSV or spreadsheet.',
    href: 'https://nocodb.com/docs/product-docs/bases/create-base',
  },
  {
    icon: 'template',
    title: 'Start from a template',
    body: 'CRM, projects, inventory and more, ready to use.',
    href: 'https://nocodb.com/templates',
  },
  {
    icon: 'invite',
    title: 'Invite your team',
    body: 'Work on the same data, each with the access they need.',
    href: 'https://nocodb.com/docs/product-docs/collaboration/workspace-collaboration',
  },
];
const AUTOMATION_STEP = {
  icon: 'automate',
  title: 'Automate the busywork',
  body: 'Run workflows when records change, on a schedule or from a webhook.',
  href: 'https://nocodb.com/docs/product-docs/automation/workflow',
};

const table = {
  role: 'presentation',
  cellPadding: 0,
  cellSpacing: 0,
  border: 0,
} as const;

const IconTile = ({ name, tint }: { name: string; tint: string }) => (
  <table {...table}>
    <tbody>
      <tr>
        <td
          width={40}
          height={40}
          align="center"
          valign="middle"
          style={{
            width: 40,
            height: 40,
            borderRadius: 10,
            backgroundColor: tint,
          }}
        >
          <img
            src={`${NC_EMAIL_ASSETS_BASE_URL}/icons/welcome/${name}.png`}
            alt=""
            width={20}
            height={20}
            style={{ display: 'block', margin: '0 auto', border: 0 }}
          />
        </td>
      </tr>
    </tbody>
  </table>
);

const hero = (file: string) => (
  <img
    src={`${NC_EMAIL_ASSETS_BASE_URL}/email-assets/welcome/${file}`}
    alt="A NocoDB base with a grid of deals"
    width={520}
    style={{
      display: 'block',
      width: '100%',
      maxWidth: 520,
      height: 'auto',
      marginTop: 32,
      border: `1px solid ${LINE}`,
      borderRadius: 12,
    }}
  />
);

// Hooks live in a child: they read the branding that RootWrapper provides.
export const Welcome = (props: WelcomeTemplateProps) => (
  <RootWrapper
    branding={props.branding}
    preview={`Your ${
      props.workspaces ? 'workspace' : 'account'
    } is ready. Here's how to get going.`}
  >
    <ContentWrapper branding={props.branding}>
      <WelcomeBody {...props} />
      <Footer variant="transactional" branding={props.branding} />
    </ContentWrapper>
  </RootWrapper>
);

const WelcomeBody = ({
  link,
  name,
  showAutomation,
  workspaces,
  branding,
}: WelcomeTemplateProps) => {
  const product = resolveProductName(branding);
  const { cta } = useBrandColors();
  // Solid tint: dark-mode clients drop transparency unevenly.
  const tint = tinycolor.mix(cta, '#ffffff', 90).toHexString();
  // White-labelled mail shows no NocoDB screenshot and links nowhere on nocodb.com.
  const ours = !branding?.enabled;
  const firstName = name?.trim().split(/\s+/)[0];
  const steps = showAutomation ? [...STEPS, AUTOMATION_STEP] : STEPS;

  return (
    <>
      <Section>
        <Kicker>Welcome aboard</Kicker>
        <h1
          className="nc-title"
          style={{
            margin: '0 0 14px',
            color: INK,
            fontSize: 30,
            lineHeight: '1.2',
            fontWeight: 700,
            letterSpacing: '-0.02em',
          }}
        >
          {firstName ? `Hi ${firstName}, welcome` : 'Welcome'} to{' '}
          <span style={{ color: cta }}>{product}</span>
        </h1>
        <Text last>
          Your {workspaces ? 'workspace' : 'account'} is ready. Turn your data
          into smart tables you can sort, filter, share and automate, with no
          code required.
        </Text>
        <ButtonRow>
          <Button href={link}>
            {workspaces ? 'Go to your workspace' : `Open ${product}`}
          </Button>
        </ButtonRow>
        {ours ? (
          <Themed light={hero('hero.jpg')} dark={hero('hero-dark.jpg')} />
        ) : null}
      </Section>
      <Section>
        <Label>Get started</Label>
        <table {...table} width="100%">
          <tbody>
            {steps.map((s, i) => (
              <tr key={s.icon}>
                <td
                  valign="top"
                  width={56}
                  style={{ width: 56, paddingTop: i ? 16 : 4 }}
                >
                  <IconTile name={s.icon} tint={tint} />
                </td>
                <td valign="top" style={{ paddingTop: i ? 16 : 4 }}>
                  <div
                    style={{
                      color: INK,
                      fontSize: 16,
                      lineHeight: '1.4',
                      fontWeight: 600,
                      margin: '0 0 3px',
                    }}
                  >
                    {ours ? (
                      <a
                        href={emailLink(s.href, 'welcome', s.icon)}
                        style={{ color: INK, textDecoration: 'none' }}
                      >
                        {s.title}&nbsp;<span style={{ color: cta }}>→</span>
                      </a>
                    ) : (
                      s.title
                    )}
                  </div>
                  <div
                    style={{ color: INK2, fontSize: 14.5, lineHeight: '1.6' }}
                  >
                    {s.body}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </>
  );
};

Welcome.PreviewProps = {
  email: 'janedoe@example.com',
  link: 'https://app.nocodb.com',
  name: 'Jane Doe',
};

export default Welcome;
