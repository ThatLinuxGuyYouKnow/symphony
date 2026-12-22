import api, { route } from '@forge/api';
import {
  extractTextFromAdf,
  findEngineeringContext,
  buildContextBriefAdf
} from './services/contextEngine';

export async function handler(event) {
  const issueKey = event?.issue?.key;
  if (!issueKey) return;

  console.log(`[Symphony Trigger] Issue created: ${issueKey}`);

  try {
    const issueRes = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels`);
    const issueData = issueRes.ok ? await issueRes.json() : {};

    const summary = issueData.fields?.summary || event.issue?.fields?.summary || '';
    const descText = extractTextFromAdf(issueData.fields?.description);
    const labels = (issueData.fields?.labels || []).join(' ');
    const queryText = `${summary} ${descText} ${labels}`.trim();

    const ctx = await findEngineeringContext(queryText, { excludeIssueKey: issueKey });
    const adfComment = buildContextBriefAdf(issueKey, ctx);

    const postRes = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/comment`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ body: adfComment })
      }
    );

    if (!postRes.ok) {
      console.error(`[Symphony Trigger] Comment failed (${postRes.status}):`, await postRes.text());
    } else {
      console.log(`[Symphony Trigger] Context brief posted on ${issueKey}`);
    }
  } catch (err) {
    console.error('[Symphony Trigger] Error:', err);
  }
}
