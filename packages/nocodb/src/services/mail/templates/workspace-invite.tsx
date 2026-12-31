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
  WorkspaceCard,
} from '~/services/mail/templates/components';

interface WorkspaceInviteTemplateProps {
  workspaceTitle: string;
  name: string;
  email: string;
  link: string;
  /** Workspace tile colour and emoji, from workspaceAvatar(). */
  color?: string;
  emoji?: string;
  branding?: WhiteLabelConfig | null;
}

export const WorkspaceInvite = ({
  workspaceTitle,
  name,
  email,
  link,
  color,
  emoji,
  branding,
}: WorkspaceInviteTemplateProps) => {
  const product = resolveProductName(branding);
  return (
    <RootWrapper
      branding={branding}
      preview={`${name} invited you to collaborate on ${product}.`}
    >
      <ContentWrapper branding={branding}>
        <Section>
          <Kicker>Invitation</Kicker>
          <Heading>
            Join {workspaceTitle} on {product}
          </Heading>
          <Text>
            <Strong>{name}</Strong> ({email}) invited you to collaborate in this
            workspace.
          </Text>
          <WorkspaceCard
            title={workspaceTitle}
            subtitle="Workspace"
            color={color}
            emoji={emoji}
          />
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

WorkspaceInvite.PreviewProps = {
  workspaceTitle: 'Acme Corp',
  name: 'Jane Doe',
  email: 'jane@example.com',
  link: 'https://app.nocodb.com',
  color: '#2952CC',
};
export default WorkspaceInvite;
