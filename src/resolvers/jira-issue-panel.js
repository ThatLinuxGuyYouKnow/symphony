import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { fetchRelatedWorkItems } from '../services/teamworkGraph';
import {
  extractTextFromAdf,
  findEngineeringContext,
  buildContextBriefAdf
} from '../services/contextEngine';

const resolver = new Resolver();

resolver.define('getIssueContext', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  const issueId = context?.extension?.issue?.id;
  const cloudId = context?.cloudId;

  if (!issueKey) return { error: 'No issue key in context.' };

  const issueRes = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels`);
  const issueData = issueRes.ok ? await issueRes.json() : {};

  const summary = issueData.fields?.summary || '';
  const descText = extractTextFromAdf(issueData.fields?.description);
  const labels = (issueData.fields?.labels || []).join(' ');
  const queryText = `${summary} ${descText} ${labels}`.trim();

  const [ctx, twg] = await Promise.all([
    findEngineeringContext(queryText, { excludeIssueKey: issueKey, graphCloudId: cloudId }),
    // Parents, children, blockers and linked items straight from the Teamwork Graph.
    fetchRelatedWorkItems(cloudId, issueId)
  ]);

  return {
    issueKey,
    summary,
    ...ctx,
    // `used` tells the UI whether Teamwork Graph signals fed the people ranking.
    teamworkGraph: { ...twg, used: Boolean(ctx.teamworkGraph?.used) }
  };
});

resolver.define('postContextComment', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) return { ok: false, error: 'Missing issue key' };

  const issueRes = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels`);
  const issueData = issueRes.ok ? await issueRes.json() : {};
  const queryText = `${issueData.fields?.summary || ''} ${extractTextFromAdf(issueData.fields?.description)}`;

  const ctx = await findEngineeringContext(queryText, { excludeIssueKey: issueKey });
  const adfComment = buildContextBriefAdf(issueKey, ctx);

  const postRes = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}/comment`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: adfComment })
    }
  );
  return { ok: postRes.ok };
});

export const handler = resolver.getDefinitions();
