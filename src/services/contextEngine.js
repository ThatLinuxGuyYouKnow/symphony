import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import {
  fetchConfluencePeople,
  fetchTeamsForUsers,
  resolveDisplayNames
} from './teamworkGraph';

const DECISION_PREFIX = 'decision:';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'does', 'not',
  'work', 'issue', 'error', 'bug', 'when', 'into', 'your', 'about', 'what',
  'who', 'how', 'why', 'can', 'are', 'was', 'were', 'page', 'app', 'users',
  'user', 'cant', 'cannot', 'need', 'needs', 'help', 'know', 'knows'
]);

export function extractKeywords(text = '') {
  const tokens = String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return [...new Set(tokens)].slice(0, 8);
}

export function extractTextFromAdf(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text' && node.text) return node.text;
  if (Array.isArray(node.content)) {
    return node.content.map(extractTextFromAdf).filter(Boolean).join(' ');
  }
  return '';
}

export async function listDecisions() {
  try {
    const res = await kvs
      .query()
      .where('key', WhereConditions.beginsWith(DECISION_PREFIX))
      .limit(50)
      .getMany();
    return (res?.results || [])
      .map((item) => item.value)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    console.error('listDecisions error:', err);
    return [];
  }
}

export async function saveDecision({
  title,
  decision,
  decidedBy,
  channel = '#engineering',
  tags = [],
  slackUrl = '',
  source = 'manual'
}) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const normalizedTags = Array.isArray(tags)
    ? tags
    : String(tags || '')
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

  const record = {
    id,
    title: String(title || '').trim(),
    decision: String(decision || '').trim(),
    decidedBy: String(decidedBy || 'Unknown Engineer').trim(),
    channel: String(channel || '#engineering').trim(),
    tags: normalizedTags,
    slackUrl: String(slackUrl || '').trim(),
    source,
    createdAt: new Date().toISOString()
  };

  await kvs.set(`${DECISION_PREFIX}${id}`, record);
  return record;
}

export async function seedDemoDecisions() {
  const existing = await listDecisions();
  if (existing.length > 0) {
    return { seeded: false, count: existing.length, message: 'Decisions already exist.' };
  }

  const samples = [
    {
      title: 'Auth Login & Refresh Token Rotation (OAuth2 + Short-Lived JWT)',
      decision:
        'Switched login session flow to 15-minute access JWTs with rotating refresh tokens stored in HTTP-only cookies. Legacy /api/v1/login endpoint returns 401 if the X-Client-Version header is missing or clock skew exceeds 30s.',
      decidedBy: 'Maya Chen',
      channel: '#auth-platform',
      tags: ['login', 'auth', 'token', 'jwt', 'oauth', '401', 'session', 'cookie'],
      slackUrl: 'https://slack.com/archives/C01AUTH/p1733901122',
      source: 'slack-seed'
    },
    {
      title: 'API Gateway Rate Limiting Backed by Redis Cluster',
      decision:
        'Moved rate-limiting state from in-memory node cache to Redis sliding-window counters (100 req/min per tenant). Fail-open mode is enabled if Redis latency > 150ms to prevent login outages.',
      decidedBy: 'Devon Okafor',
      channel: '#backend-arch',
      tags: ['redis', 'rate-limit', 'gateway', 'login', 'latency', 'outage', 'api'],
      slackUrl: 'https://slack.com/archives/C02ARCH/p1733845100',
      source: 'slack-seed'
    },
    {
      title: 'Billing Webhook Idempotency & Dead-Letter Queue',
      decision:
        'All Stripe and billing webhooks must check the idempotency key in Postgres before processing. Failed events retry 3x with exponential backoff before landing in SQS billing-dlq.',
      decidedBy: 'Elena Rostova',
      channel: '#payments-eng',
      tags: ['billing', 'stripe', 'webhook', 'sqs', 'postgres', 'idempotency', 'retry'],
      slackUrl: 'https://slack.com/archives/C03PAY/p1733760400',
      source: 'slack-seed'
    },
    {
      title: 'Frontend SSO Redirect Loop Fix on Safari ITP',
      decision:
        'Safari Intelligent Tracking Prevention blocks cross-site third-party auth cookies on login. Always route SSO callbacks through auth.arocket-app.com first-party CNAME.',
      decidedBy: 'Maya Chen',
      channel: '#frontend-infra',
      tags: ['login', 'sso', 'safari', 'redirect', 'frontend', 'cookie', 'auth'],
      slackUrl: 'https://slack.com/archives/C04FE/p1733699200',
      source: 'slack-seed'
    }
  ];

  for (const s of samples) {
    await saveDecision(s);
  }
  return { seeded: true, count: samples.length, message: `Seeded ${samples.length} engineering decisions.` };
}

function scoreMatch(keywords, text, tags = []) {
  if (!keywords.length) return 0;
  const hay = `${text} ${(tags || []).join(' ')}`.toLowerCase();
  let score = 0;
  for (const kw of keywords) {
    if ((tags || []).some((t) => t.toLowerCase() === kw)) score += 3;
    else if (hay.includes(kw)) score += 1;
  }
  return score;
}

async function searchConfluenceDocs(keywords) {
  if (!keywords.length) return [];
  try {
    const terms = keywords.slice(0, 4).map((k) => `text ~ "${k}"`).join(' OR ');
    const cql = `type = page AND (${terms})`;
    const res = await api.asApp().requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=5`
    );
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map((r) => ({
      id: r.content?.id || '',
      title: r.title || r.content?.title || 'Untitled Confluence Page',
      excerpt: (r.excerpt || '').replace(/<[^>]+>/g, ''),
      spaceName: r.resultGlobalContainer?.title || 'Confluence',
      urlPath: r.url ? `/wiki${r.url}` : '',
      author: r.content?.history?.createdBy?.displayName || ''
    }));
  } catch (err) {
    // Graceful fallback if Confluence is not yet connected on this site
    console.log('Confluence search skipped/unavailable:', err.message);
    return [];
  }
}

async function searchSimilarJiraIssues(keywords, excludeKey = '') {
  if (!keywords.length) return [];
  try {
    const safeTerms = keywords.slice(0, 4).join(' ');
    const jql = `text ~ "${safeTerms}" ORDER BY updated DESC`;
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        jql,
        maxResults: 8,
        fields: ['summary', 'status', 'assignee', 'reporter', 'comment', 'updated']
      })
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.issues || [])
      .filter((i) => i.key !== excludeKey)
      .slice(0, 5)
      .map((i) => {
        const commenters = (i.fields?.comment?.comments || [])
          .map((c) => c.author?.displayName)
          .filter(Boolean);
        return {
          key: i.key,
          summary: i.fields?.summary || '',
          status: i.fields?.status?.name || '',
          assignee: i.fields?.assignee?.displayName || '',
          assigneeAccountId: i.fields?.assignee?.accountId || '',
          reporter: i.fields?.reporter?.displayName || '',
          commenters: [...new Set(commenters)]
        };
      });
  } catch (err) {
    console.log('Jira search error:', err.message);
    return [];
  }
}

/**
 * @param {string} queryText Free-text question or issue text.
 * @param {object} [options]
 * @param {string} [options.excludeIssueKey] Issue to leave out of "similar issues".
 * @param {string} [options.graphCloudId] When set, ALSO use Teamwork Graph signals
 *   (page owners/contributors, team membership). Only pass this when running as
 *   a signed-in Atlassian user (Hub, issue panel): the Teamwork Graph cannot be
 *   called without a user, so Slack, triggers and Rovo actions leave it unset.
 */
export async function findEngineeringContext(queryText, options = {}) {
  const { excludeIssueKey = '', graphCloudId = '' } = options;
  const keywords = extractKeywords(queryText);

  const [allDecisions, confluenceDocs, similarIssues] = await Promise.all([
    listDecisions(),
    searchConfluenceDocs(keywords),
    searchSimilarJiraIssues(keywords, excludeIssueKey)
  ]);

  const matchedDecisions = allDecisions
    .map((d) => ({
      ...d,
      score: scoreMatch(keywords, `${d.title} ${d.decision}`, d.tags)
    }))
    .filter((d) => d.score > 0 || keywords.length === 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  // Rank "Best Person" from Slack decision owners + Jira resolvers/commenters + Confluence authors
  const peopleMap = new Map();
  const addSignal = (name, points, reason, accountId = '') => {
    if (!name || name === 'Unknown Engineer') return;
    if (!peopleMap.has(name)) {
      peopleMap.set(name, { name, score: 0, reasons: [], accountId: '' });
    }
    const entry = peopleMap.get(name);
    if (accountId && !entry.accountId) entry.accountId = accountId;
    entry.score += points;
    if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
  };

  for (const d of matchedDecisions) {
    addSignal(d.decidedBy, 4 + d.score, `Made decision in ${d.channel}: "${d.title}"`);
  }
  for (const issue of similarIssues) {
    if (issue.assignee) {
      addSignal(
        issue.assignee,
        3,
        `Assigned to related ticket ${issue.key} (${issue.status})`,
        issue.assigneeAccountId
      );
    }
    for (const commenter of issue.commenters) {
      addSignal(commenter, 1, `Contributed on ${issue.key}`);
    }
  }
  for (const doc of confluenceDocs) {
    if (doc.author) {
      addSignal(doc.author, 2, `Authored Confluence doc "${doc.title}"`);
    }
  }

  // OPTIONAL Teamwork Graph enrichment (user context only). Failures never
  // break the answer: we simply keep the ranking built from the signals above.
  const teamworkGraph = { used: false, reason: '' };
  if (graphCloudId) {
    const { signals, reason } = await fetchConfluencePeople(graphCloudId, confluenceDocs);
    teamworkGraph.reason = reason;
    if (signals.length) {
      teamworkGraph.used = true;
      const names = await resolveDisplayNames(signals.map((sig) => sig.accountId));
      for (const sig of signals) {
        addSignal(names[sig.accountId], sig.points, sig.reason, sig.accountId);
      }
    }
  }

  const bestPeople = [...peopleMap.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  // Annotate the top people with their Atlassian teams, when we know who they are.
  if (graphCloudId) {
    const teamsById = await fetchTeamsForUsers(bestPeople.map((p) => p.accountId));
    for (const person of bestPeople) {
      const teams = teamsById[person.accountId];
      if (teams?.length) {
        teamworkGraph.used = true;
        person.teams = teams;
        person.reasons.push(`Member of team ${teams.join(', ')} (Teamwork Graph)`);
      }
    }
  }

  return {
    keywords,
    decisions: matchedDecisions,
    confluenceDocs,
    similarIssues,
    bestPeople,
    teamworkGraph
  };
}

export function buildContextBriefAdf(issueKey, ctx) {
  const content = [
    {
      type: 'heading',
      attrs: { level: 3 },
      content: [{ type: 'text', text: `Symphony Context Brief for ${issueKey}` }]
    }
  ];

  if (ctx.bestPeople.length > 0) {
    content.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Best Person(s) to Ping:', marks: [{ type: 'strong' }] }
      ]
    });
    content.push({
      type: 'bulletList',
      content: ctx.bestPeople.map((p) => ({
        type: 'listItem',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: p.name, marks: [{ type: 'strong' }] },
              { type: 'text', text: ` — ${p.reasons.slice(0, 2).join('; ')}` }
            ]
          }
        ]
      }))
    });
  }

  if (ctx.decisions.length > 0) {
    content.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Relevant Engineering Decisions (Slack):', marks: [{ type: 'strong' }] }
      ]
    });
    content.push({
      type: 'bulletList',
      content: ctx.decisions.map((d) => {
        const line = [
          { type: 'text', text: `${d.title}`, marks: [{ type: 'strong' }] },
          { type: 'text', text: ` (Decided by ${d.decidedBy} in ${d.channel}): ${d.decision}` }
        ];
        // Seeded demo decisions carry placeholder Slack URLs, so only real links are shown.
        if (d.slackUrl && d.source !== 'slack-seed') {
          line.push({ type: 'text', text: ' ' });
          line.push({
            type: 'text',
            text: '[Slack Thread]',
            marks: [{ type: 'link', attrs: { href: d.slackUrl } }]
          });
        }
        return {
          type: 'listItem',
          content: [{ type: 'paragraph', content: line }]
        };
      })
    });
  }

  if (ctx.confluenceDocs.length > 0) {
    content.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Related Confluence Docs:', marks: [{ type: 'strong' }] }
      ]
    });
    content.push({
      type: 'bulletList',
      content: ctx.confluenceDocs.map((doc) => ({
        type: 'listItem',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: `${doc.title} (${doc.spaceName})`, marks: [{ type: 'strong' }] },
              { type: 'text', text: doc.excerpt ? ` — ${doc.excerpt.slice(0, 140)}...` : '' }
            ]
          }
        ]
      }))
    });
  }

  if (ctx.similarIssues.length > 0) {
    content.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Similar Historical Tickets:', marks: [{ type: 'strong' }] }
      ]
    });
    content.push({
      type: 'bulletList',
      content: ctx.similarIssues.map((i) => ({
        type: 'listItem',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: `${i.key}: ${i.summary} [${i.status}]` },
              { type: 'text', text: i.assignee ? ` — Assignee: ${i.assignee}` : '' }
            ]
          }
        ]
      }))
    });
  }

  if (
    ctx.bestPeople.length === 0 &&
    ctx.decisions.length === 0 &&
    ctx.confluenceDocs.length === 0 &&
    ctx.similarIssues.length === 0
  ) {
    content.push({
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: 'No prior Slack decisions, Confluence docs, or matching tickets found yet. Open Symphony Hub (Apps → Symphony Hub) to seed or connect engineering decisions, or ask Symphony in Rovo.'
        }
      ]
    });
  }

  return { type: 'doc', version: 1, content };
}

// ---------------------------------------------------------------------------
// Slack configuration helpers
// ---------------------------------------------------------------------------

// Storage key under which the Slack bot token and defaults are kept.
const SLACK_CONFIG_KEY = 'config:slack';
// The signing secret is stored with kvs.setSecret (encrypted, never readable from the UI).
const SLACK_SIGNING_SECRET_KEY = 'config:slack-signing-secret';

/** Read the Slack signing secret used to verify incoming requests ('' if unset). */
export async function getSlackSigningSecret() {
  try {
    return (await kvs.getSecret(SLACK_SIGNING_SECRET_KEY)) || '';
  } catch {
    return '';
  }
}

/**
 * Read the saved Slack config. Returns an empty object if nothing is saved
 * (or storage is unavailable) so callers never have to handle a null.
 */
export async function getSlackConfig() {
  try {
    return (await kvs.get(SLACK_CONFIG_KEY)) || {};
  } catch {
    return {};
  }
}

/**
 * Save the Slack bot token / default channel. The raw token is never returned;
 * only a masked preview is sent back so the UI can show "connected".
 */
export async function saveSlackConfig({ botToken, signingSecret, defaultChannel = '#engineering' }) {
  const existing = await getSlackConfig();
  const next = {
    botToken: botToken !== undefined ? String(botToken).trim() : existing.botToken || '',
    defaultChannel: String(defaultChannel || existing.defaultChannel || '#engineering').trim(),
    updatedAt: new Date().toISOString()
  };
  await kvs.set(SLACK_CONFIG_KEY, next);

  // Only touch the signing secret when a new, non-empty value was provided.
  if (signingSecret !== undefined && String(signingSecret).trim()) {
    await kvs.setSecret(SLACK_SIGNING_SECRET_KEY, String(signingSecret).trim());
  }
  const hasSigningSecret = Boolean(await getSlackSigningSecret());

  return {
    configured: Boolean(next.botToken),
    signingSecretConfigured: hasSigningSecret,
    defaultChannel: next.defaultChannel,
    tokenPreview: next.botToken ? `${next.botToken.slice(0, 9)}...${next.botToken.slice(-4)}` : ''
  };
}
