import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tag,
  Text,
  useProductContext
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';

const App = () => {
  const context = useProductContext();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [postedMsg, setPostedMsg] = useState('');

  const loadContext = async () => {
    setLoading(true);
    try {
      const res = await invoke('getIssueContext');
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (context?.extension?.issue?.key) {
      loadContext();
    }
  }, [context?.extension?.issue?.key]);

  const handlePostComment = async () => {
    setPosting(true);
    setPostedMsg('');
    const res = await invoke('postContextComment');
    setPosting(false);
    setPostedMsg(res?.ok ? 'Context brief posted to comments!' : 'Could not post comment.');
  };

  const handleAskRovo = async () => {
    await rovo.open({
      type: 'forge',
      agentName: 'Symphony Context Guide',
      agentKey: 'symphony-agent',
      prompt: `Find engineering decisions and the best person for ${data?.issueKey}: "${data?.summary || ''}"`
    });
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" />
        <Text>Symphony is gathering engineering context...</Text>
      </Inline>
    );
  }

  const twg = data?.teamworkGraph;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Heading as="h3">Symphony Engineering Context</Heading>
        <Inline space="space.100">
          <Button appearance="subtle" onClick={loadContext}>Refresh</Button>
          <Button appearance="primary" onClick={handleAskRovo}>Ask Symphony (Rovo)</Button>
          <Button isDisabled={posting} onClick={handlePostComment}>
            {posting ? 'Posting...' : 'Post Brief to Comment'}
          </Button>
        </Inline>
      </Inline>

      {postedMsg ? (
        <SectionMessage appearance="confirmation">
          <Text>{postedMsg}</Text>
        </SectionMessage>
      ) : null}

      {/* Best Person Section */}
      <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
        <Stack space="space.100">
          <Heading as="h4">Best Person(s) to Contact</Heading>
          {data?.bestPeople?.length ? (
            data.bestPeople.map((p) => (
              <Stack key={p.name} space="space.050">
                <Inline space="space.100" alignBlock="center">
                  <Lozenge appearance="success">{p.name}</Lozenge>
                  <Text>Confidence score: {p.score}</Text>
                </Inline>
                <Text>{p.reasons.join(' • ')}</Text>
              </Stack>
            ))
          ) : (
            <Text>No expert matches yet — seed sample decisions in Apps → Symphony Hub.</Text>
          )}
        </Stack>
      </Box>

      {/* Slack Decisions Section */}
      <Stack space="space.100">
        <Heading as="h4">Engineering Decisions (Slack)</Heading>
        {data?.decisions?.length ? (
          data.decisions.map((d) => (
            <Box key={d.id} padding="space.150" backgroundColor="color.background.neutral">
              <Stack space="space.075">
                <Inline spread="space-between">
                  <Text>{d.title}</Text>
                  <Lozenge appearance="inprogress">{d.channel}</Lozenge>
                </Inline>
                <Text>{d.decision}</Text>
                <Inline space="space.100" alignBlock="center">
                  <Tag text={`Decided by: ${d.decidedBy}`} />
                  {d.slackUrl ? <Link href={d.slackUrl}>Open Slack Thread</Link> : null}
                </Inline>
              </Stack>
            </Box>
          ))
        ) : (
          <Text>No matching Slack decisions found for keywords: {(data?.keywords || []).join(', ')}</Text>
        )}
      </Stack>

      {/* Confluence & Similar Jira Issues */}
      <Inline space="space.200">
        <Stack space="space.075">
          <Heading as="h4">Confluence Docs ({data?.confluenceDocs?.length || 0})</Heading>
          {data?.confluenceDocs?.length ? (
            data.confluenceDocs.map((doc) => (
              <Text key={doc.id}>• {doc.title} ({doc.spaceName})</Text>
            ))
          ) : (
            <Text>No matching Confluence pages found yet.</Text>
          )}
        </Stack>

        <Stack space="space.075">
          <Heading as="h4">Similar Jira Issues ({data?.similarIssues?.length || 0})</Heading>
          {data?.similarIssues?.length ? (
            data.similarIssues.map((i) => (
              <Text key={i.key}>
                • {i.key}: {i.summary} [{i.status}]
              </Text>
            ))
          ) : (
            <Text>No similar historical tickets yet.</Text>
          )}
        </Stack>
      </Inline>

      {/* Teamwork Graph Status */}
      <SectionMessage
        title="Atlassian Teamwork Graph"
        appearance={twg?.available ? 'information' : 'warning'}
      >
        {twg?.available ? (
          <Text>
            Connected to Teamwork Graph. {twg.related?.length || 0} related work item(s) found
            (parents, children, blockers, links).
            {data?.teamworkGraph?.used ? ' People ranking also uses Teamwork Graph signals.' : ''}
          </Text>
        ) : (
          <Text>
            Teamwork Graph fallback active ({twg?.reason || 'awaiting org scope approval'}).
          </Text>
        )}
        {twg?.related?.length ? (
          <Stack space="space.050">
            {twg.related.map((r) => (
              <Text key={r.id}>• {r.title}</Text>
            ))}
          </Stack>
        ) : null}
      </SectionMessage>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
