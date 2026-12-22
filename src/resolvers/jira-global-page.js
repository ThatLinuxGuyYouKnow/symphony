import Resolver from '@forge/resolver';
import { webTrigger } from '@forge/api';
import {
  listDecisions,
  saveDecision,
  seedDemoDecisions,
  findEngineeringContext,
  getSlackConfig,
  getSlackSigningSecret,
  saveSlackConfig
} from '../services/contextEngine';

const resolver = new Resolver();

resolver.define('getHubData', async () => {
  const [decisions, slackCfg, signingSecret, webhookUrl] = await Promise.all([
    listDecisions(),
    getSlackConfig(),
    getSlackSigningSecret(),
    // Generates (or reuses) the public URL Slack will call.
    webTrigger.getUrl('slack-webtrigger', true).catch((e) => `Error: ${e.message}`)
  ]);
  return {
    decisions,
    webhookUrl,
    slackConfigured: Boolean(slackCfg.botToken),
    signingSecretConfigured: Boolean(signingSecret),
    slackDefaultChannel: slackCfg.defaultChannel || '#engineering',
    slackTokenPreview: slackCfg.botToken
      ? `${slackCfg.botToken.slice(0, 9)}...${slackCfg.botToken.slice(-4)}`
      : ''
  };
});

resolver.define('saveSlackSettings', async ({ payload }) => {
  return saveSlackConfig(payload || {});
});

resolver.define('seedDecisions', async () => {
  const result = await seedDemoDecisions();
  const decisions = await listDecisions();
  return { ...result, decisions };
});

resolver.define('addDecision', async ({ payload }) => {
  const saved = await saveDecision(payload || {});
  const decisions = await listDecisions();
  return { saved, decisions };
});

resolver.define('askBestPerson', async ({ payload, context }) => {
  const question = payload?.question || '';
  // The Hub runs as a signed-in user, so Teamwork Graph signals can be included.
  const ctx = await findEngineeringContext(question, { graphCloudId: context?.cloudId });
  return { question, ...ctx };
});

export const handler = resolver.getDefinitions();
