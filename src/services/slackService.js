import { fetch } from '@forge/api';

/**
 * Shared Slack helpers used by both the web trigger (fast path)
 * and the queue consumer (slow path).
 */

/**
 * Turn free text into up to 6 lowercase keyword tags (words longer than 3 chars).
 * Used so captured decisions can be found by later searches.
 */
export function toTags(text) {
  return String(text || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 6);
}

/**
 * Pick the first sentence of a decision as the "direct answer".
 * Takes a second sentence when the first one is very short, so the answer
 * still carries enough detail to be useful on its own.
 */
function directAnswer(decisionText) {
  const sentences = String(decisionText || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return '';
  return sentences[0].length < 60 && sentences[1] ? `${sentences[0]} ${sentences[1]}` : sentences[0];
}

/**
 * Keep only items that score at least half as well as the best match.
 * This drops weak keyword hits (e.g. an auth decision showing up for a
 * rate-limiting question just because both mention "state").
 */
function strongMatches(items) {
  const top = items[0]?.score || 0;
  const threshold = Math.max(1, top * 0.5);
  return items.filter((item) => (item.score || 0) >= threshold);
}

/** A Confluence doc counts as relevant if its title/excerpt mentions a query keyword. */
function isRelevantDoc(doc, keywords) {
  const hay = `${doc.title} ${doc.excerpt || ''}`.toLowerCase();
  return (keywords || []).some((kw) => hay.includes(kw));
}

/**
 * Real Slack permalinks only exist for decisions captured from Slack
 * (📌, /decide, @Symphony decide). Seeded demo data has placeholder URLs,
 * so those are shown as plain text instead of dead links.
 */
function threadLine(d) {
  // 'slack-seed' is demo data with placeholder links, so it is excluded.
  const source = String(d.source || '');
  const isRealSlackLink = source.startsWith('slack-') && source !== 'slack-seed' && d.slackUrl;
  const label = isRealSlackLink ? `<${d.slackUrl}|${d.title}>` : `*${d.title}*`;
  return `• ${label} — ${d.decidedBy}, ${d.channel}`;
}

/**
 * Build a short, answer-first Slack reply:
 *   1. Direct answer (from the best-matching decision)
 *   2. Who to follow up with
 *   3. Source threads and related docs
 * Returns { text, blocks }: `text` is the plain fallback shown in notifications.
 */
export function formatSlackBlocks(question, ctx) {
  const decisions = strongMatches(ctx.decisions || []);
  const people = strongMatches(ctx.bestPeople || []);
  const docs = (ctx.confluenceDocs || []).filter((d) => isRelevantDoc(d, ctx.keywords)).slice(0, 2);
  const topDecision = decisions[0];

  const blocks = [];
  let text;

  // 1) The direct answer.
  if (topDecision) {
    text = directAnswer(topDecision.decision);
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text } });
  } else {
    text = `I couldn't find a recorded decision about "${question}" yet.`;
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `_${text}_` } });
  }

  // 2) Who to follow up with. The first reason explains why they are the right person.
  if (people.length) {
    const [first, ...others] = people;
    const why = first.reasons[0] ? ` (${first.reasons[0].charAt(0).toLowerCase()}${first.reasons[0].slice(1)})` : '';
    let followUp = `You might want to check in with *${first.name}*${why}.`;
    if (others.length) followUp += ` Also: ${others.map((p) => p.name).join(', ')}.`;
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: followUp } });
  }

  // 3) Sources: decision threads, then related Confluence docs.
  const sourceLines = [
    ...decisions.slice(0, 3).map(threadLine),
    ...docs.map((doc) => `• :page_facing_up: ${doc.title} (${doc.spaceName})`)
  ];
  if (sourceLines.length) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `*Threads & docs*\n${sourceLines.join('\n')}` }]
    });
  }

  return { text, blocks };
}

/**
 * Call a Slack Web API method. GET calls send params in the query string,
 * POST calls send a JSON body. Returns null when no token is configured.
 */
export async function slackApi(method, botToken, paramsOrBody, isPost = false) {
  if (!botToken) return null;
  const url = isPost
    ? `https://slack.com/api/${method}`
    : `https://slack.com/api/${method}?${new URLSearchParams(paramsOrBody).toString()}`;

  const res = await fetch(url, {
    method: isPost ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${botToken}`,
      ...(isPost ? { 'Content-Type': 'application/json' } : {})
    },
    ...(isPost ? { body: JSON.stringify(paramsOrBody) } : {})
  });
  const json = await res.json();
  // Slack answers HTTP 200 even on failure; the real result is in `ok` / `error`.
  // Log failures (e.g. not_in_channel, missing_scope) so they are visible in `forge logs`.
  if (json && json.ok === false) {
    console.error(`[Symphony Slack] ${method} failed: ${json.error}${json.needed ? ` (needs scope: ${json.needed})` : ''}`);
  }
  return json;
}

/**
 * Post a delayed slash-command reply to Slack's one-time response_url.
 * No bot token is needed; the URL itself is the credential (valid 30 min, 5 uses).
 */
export async function postToResponseUrl(responseUrl, payload) {
  if (!responseUrl) return;
  const res = await fetch(responseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    console.error(`[Symphony Slack] response_url returned ${res.status}`);
  }
}

/** Look up a Slack user's display name, falling back to the raw ID. */
export async function resolveSlackUserName(botToken, userId) {
  if (!botToken || !userId) return userId || 'Slack Engineer';
  const info = await slackApi('users.info', botToken, { user: userId });
  return info?.user?.profile?.display_name || info?.user?.real_name || info?.user?.name || userId;
}

/** Look up a Slack channel's name, falling back to the raw ID. */
export async function resolveChannelName(botToken, channelId) {
  if (!botToken || !channelId) return '#slack';
  const info = await slackApi('conversations.info', botToken, { channel: channelId });
  return info?.channel?.name ? `#${info.channel.name}` : `#${channelId}`;
}
