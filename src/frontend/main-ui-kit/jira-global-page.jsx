import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  Text,
  TextArea,
  Textfield
} from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [decisions, setDecisions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');

  // @bestperson tester state
  const [question, setQuestion] = useState('Who knows about login 401 token errors?');
  const [answer, setAnswer] = useState(null);
  const [asking, setAsking] = useState(false);

  // Add decision form state
  const [title, setTitle] = useState('');
  const [decision, setDecision] = useState('');
  const [decidedBy, setDecidedBy] = useState('');
  const [channel, setChannel] = useState('#backend-arch');
  const [tags, setTags] = useState('');

  // Slack setup state
  const [webhookUrl, setWebhookUrl] = useState('');
  const [slackConfigured, setSlackConfigured] = useState(false);
  const [slackPreview, setSlackPreview] = useState('');
  const [botToken, setBotToken] = useState('');
  const [signingSecret, setSigningSecret] = useState('');
  const [signingConfigured, setSigningConfigured] = useState(false);

  const loadHub = async () => {
    setLoading(true);
    const res = await invoke('getHubData');
    setDecisions(res?.decisions || []);
    setWebhookUrl(res?.webhookUrl || '');
    setSlackConfigured(Boolean(res?.slackConfigured));
    setSlackPreview(res?.slackTokenPreview || '');
    setSigningConfigured(Boolean(res?.signingSecretConfigured));
    setLoading(false);
  };

  useEffect(() => {
    loadHub();
  }, []);

  const handleSeed = async () => {
    const res = await invoke('seedDecisions');
    setDecisions(res?.decisions || []);
    setStatusMsg(res?.message || 'Seeded demo decisions.');
  };

  const handleAsk = async () => {
    if (!question.trim()) return;
    setAsking(true);
    const res = await invoke('askBestPerson', { question });
    setAnswer(res);
    setAsking(false);
  };

  const handleAddDecision = async () => {
    if (!title.trim() || !decision.trim() || !decidedBy.trim()) {
      setStatusMsg('Please fill in Title, Decision, and Decided By.');
      return;
    }
    const res = await invoke('addDecision', {
      title,
      decision,
      decidedBy,
      channel,
      tags,
      source: 'symphony-hub'
    });
    setDecisions(res?.decisions || []);
    setTitle('');
    setDecision('');
    setDecidedBy('');
    setTags('');
    setStatusMsg('Engineering decision saved to Symphony!');
  };

  // Saves the Slack bot token; the resolver returns only a masked preview.
  const handleSaveSlack = async () => {
    // Send only the fields the admin typed, so an empty box never wipes a saved value.
    const payload = {};
    if (botToken.trim()) payload.botToken = botToken;
    if (signingSecret.trim()) payload.signingSecret = signingSecret;
    if (Object.keys(payload).length === 0) {
      setStatusMsg('Enter a Bot Token and/or Signing Secret first.');
      return;
    }
    const res = await invoke('saveSlackSettings', payload);
    setSlackConfigured(Boolean(res?.configured));
    setSlackPreview(res?.tokenPreview || '');
    setSigningConfigured(Boolean(res?.signingSecretConfigured));
    setBotToken('');
    setSigningSecret('');
    setStatusMsg('Slack settings saved in Forge Storage!');
  };

  return (
    <Box padding="space.300">
      <Stack space="space.250">
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Heading as="h1">Symphony Hub</Heading>
            <Text>
              Engineering context where your team needs it — Slack decisions, Confluence docs, and Best Person routing.
            </Text>
          </Stack>
          <Button appearance="primary" onClick={handleSeed}>
            Seed Demo Slack Decisions
          </Button>
        </Inline>

        {statusMsg ? (
          <SectionMessage appearance="confirmation">
            <Text>{statusMsg}</Text>
          </SectionMessage>
        ) : null}

        <Tabs id="symphony-hub-tabs">
          <TabList>
            <Tab>@bestperson Simulator</Tab>
            <Tab>Engineering Decisions ({decisions.length})</Tab>
            <Tab>Log Decision</Tab>
            <Tab>Slack Setup</Tab>
          </TabList>

          {/* Tab 1: @bestperson Simulator */}
          <TabPanel>
            <Stack space="space.200">
              <Text>
                Simulate asking Slack @Symphony /bestperson who owns a system or why a decision was made:
              </Text>
              <Inline space="space.100">
                <Textfield
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g. Who knows about login 401 errors?"
                />
                <Button appearance="primary" isDisabled={asking} onClick={handleAsk}>
                  {asking ? 'Searching...' : 'Ask @bestperson'}
                </Button>
              </Inline>

              {answer ? (
                <Stack space="space.150">
                  <Heading as="h3">Recommended Contacts</Heading>
                  {answer.bestPeople?.length ? (
                    answer.bestPeople.map((p) => (
                      <Box key={p.name} padding="space.150" backgroundColor="color.background.neutral">
                        <Stack space="space.050">
                          <Inline space="space.100">
                            <Lozenge appearance="success">{p.name}</Lozenge>
                            <Text>Score: {p.score}</Text>
                          </Inline>
                          <Text>{p.reasons.join(' • ')}</Text>
                        </Stack>
                      </Box>
                    ))
                  ) : (
                    <Text>No matches yet — click "Seed Demo Slack Decisions" above first!</Text>
                  )}

                  <Heading as="h4">Supporting Decisions ({answer.decisions?.length || 0})</Heading>
                  {(answer.decisions || []).map((d) => (
                    <Text key={d.id}>
                      • {d.title} ({d.decidedBy} in {d.channel}): {d.decision}
                    </Text>
                  ))}
                </Stack>
              ) : null}
            </Stack>
          </TabPanel>

          {/* Tab 2: Decisions Explorer */}
          <TabPanel>
            {loading ? (
              <Spinner />
            ) : (
              <Stack space="space.150">
                {decisions.length === 0 ? (
                  <Text>No decisions recorded yet. Click "Seed Demo Slack Decisions" to load sample data.</Text>
                ) : (
                  decisions.map((d) => (
                    <Box key={d.id} padding="space.150" backgroundColor="color.background.neutral.subtle">
                      <Stack space="space.075">
                        <Inline spread="space-between">
                          <Heading as="h4">{d.title}</Heading>
                          <Lozenge appearance="inprogress">{d.channel}</Lozenge>
                        </Inline>
                        <Text>{d.decision}</Text>
                        <Inline space="space.100">
                          <Tag text={`Owner: ${d.decidedBy}`} />
                          {(d.tags || []).map((t) => (
                            <Tag key={t} text={`#${t}`} />
                          ))}
                        </Inline>
                      </Stack>
                    </Box>
                  ))
                )}
              </Stack>
            )}
          </TabPanel>

          {/* Tab 3: Manual Log */}
          <TabPanel>
            <Stack space="space.150">
              <Textfield
                placeholder="Decision title (e.g. Use Redis for session caching)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <TextArea
                placeholder="What was decided and why?"
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
              />
              <Inline space="space.100">
                <Textfield
                  placeholder="Decided by (e.g. Maya Chen)"
                  value={decidedBy}
                  onChange={(e) => setDecidedBy(e.target.value)}
                />
                <Textfield
                  placeholder="Channel (e.g. #backend-arch)"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                />
                <Textfield
                  placeholder="Tags (comma-separated: auth, login, redis)"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                />
              </Inline>
              <Button appearance="primary" onClick={handleAddDecision}>
                Save Engineering Decision
              </Button>
            </Stack>
          </TabPanel>

          {/* Tab 4: Slack Setup */}
          <TabPanel>
            <Stack space="space.200">
              <SectionMessage
                title={slackConfigured ? `Slack Connected (${slackPreview})` : 'Connect Your Slack Workspace'}
                appearance={slackConfigured ? 'confirmation' : 'information'}
              >
                <Text>
                  Save your Slack Signing Secret first (Symphony rejects unsigned requests), then paste this Web Trigger URL into your Slack App (Slash Commands & Event Subscriptions):
                </Text>
              </SectionMessage>

              <Textfield
                label="Symphony Slack Endpoint (Web Trigger URL)"
                value={webhookUrl}
                isReadOnly
              />

              <Textfield
                label="Slack Bot User OAuth Token (xoxb-...)"
                placeholder="xoxb-..."
                type="password"
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
              />
              <Textfield
                label={`Slack Signing Secret (Basic Information page)${signingConfigured ? ' - saved' : ' - REQUIRED'}`}
                placeholder="Paste to save or replace"
                type="password"
                value={signingSecret}
                onChange={(e) => setSigningSecret(e.target.value)}
              />
              <Button appearance="primary" onClick={handleSaveSlack}>
                Save Slack Settings
              </Button>

              <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
                <Stack space="space.075">
                  <Heading as="h4">Supported Slack Workflows</Heading>
                  <Text>• /bestperson &lt;question&gt; — Routes to the right engineer + cites Slack &amp; Confluence context</Text>
                  <Text>• /decide Title | Details | Owner — Saves a decision directly to Symphony</Text>
                  <Text>• React with 📌 (pushpin) on any Slack message — Auto-captures the decision + permalink</Text>
                  <Text>• @Symphony &lt;question&gt; — Answers right in the Slack thread</Text>
                </Stack>
              </Box>
            </Stack>
          </TabPanel>
        </Tabs>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
