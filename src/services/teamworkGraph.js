import api, { route } from '@forge/api';

/**
 * Teamwork Graph helpers.
 *
 * Important rules of the Teamwork Graph API:
 *  - It can ONLY be called as a user (api.asUser()), never as the app. Code that
 *    runs without an Atlassian user (Slack webhook, queue consumer, triggers)
 *    therefore cannot use this file.
 *  - Results are permission-filtered for that user.
 *  - A missing scope does NOT raise an error; it returns empty results.
 *
 * Every function here is "best effort": it never throws. On any problem it
 * returns an empty result plus a `reason`, so callers can fall back safely.
 *
 * We only use Atlassian's documented "curated queries" and only select the
 * universal `id` (ARI) field, which keeps us away from schema details that
 * could change during the Preview phase.
 * Docs: https://developer.atlassian.com/platform/teamwork-graph/curated-queries/
 */

// Curated queries cap `first` at 25.
const PAGE_SIZE = 10;

/** Run a GraphQL query against Teamwork Graph as the current user. */
async function runGraphQuery(query, variables) {
  try {
    const res = await api.asUser().requestTeamworkGraph(query, variables);
    const json = typeof res?.json === 'function' ? await res.json() : res;
    if (json?.errors?.length) {
      return { data: null, reason: json.errors[0]?.message || 'Teamwork Graph query error' };
    }
    return { data: json?.data || null, reason: '' };
  } catch (err) {
    return { data: null, reason: err.message };
  }
}

/** Pull the Atlassian account ID out of a user ARI (ari:cloud:identity::user/<accountId>). */
function accountIdFromAri(ari) {
  const match = String(ari || '').match(/^ari:cloud:identity::user\/(.+)$/);
  return match ? match[1] : '';
}

/** Collect the ids of all nodes under `edges` of a connection. */
function nodeIds(connection) {
  return (connection?.edges || []).map((e) => e?.node?.id).filter(Boolean);
}

/**
 * Find people connected to Confluence pages.
 * Uses `confluencePageOwners` and `confluencePageContributors`.
 *
 * @param {string} cloudId Site cloud ID.
 * @param {Array<{id: string, title: string}>} docs Confluence pages from the search.
 * @returns {Promise<{signals: Array, reason: string}>}
 *   signals: [{ accountId, points, reason }]
 */
export async function fetchConfluencePeople(cloudId, docs) {
  const pages = (docs || []).filter((d) => d.id).slice(0, 3);
  if (!cloudId || pages.length === 0) return { signals: [], reason: '' };

  // One request for all pages: aliased fields (o0/c0, o1/c1, ...) with variables for the ARIs.
  const varDefs = pages.map((_, i) => `$p${i}: ID!`).join(', ');
  const fields = pages
    .map(
      (_, i) => `
    o${i}: confluencePageOwners(id: $p${i}, first: ${PAGE_SIZE}) { edges { node { ... on AtlassianUser { id } } } }
    c${i}: confluencePageContributors(id: $p${i}, first: ${PAGE_SIZE}) { edges { node { ... on AtlassianUser { id } } } }`
    )
    .join('');
  const variables = {};
  pages.forEach((p, i) => {
    variables[`p${i}`] = `ari:cloud:confluence:${cloudId}:page/${p.id}`;
  });

  const { data, reason } = await runGraphQuery(`query symphony_pagePeople(${varDefs}) {${fields}\n}`, variables);
  if (!data) return { signals: [], reason };

  const signals = [];
  pages.forEach((p, i) => {
    for (const ari of nodeIds(data[`o${i}`])) {
      signals.push({
        accountId: accountIdFromAri(ari),
        points: 3,
        reason: `Owns Confluence doc "${p.title}" (Teamwork Graph)`
      });
    }
    for (const ari of nodeIds(data[`c${i}`])) {
      signals.push({
        accountId: accountIdFromAri(ari),
        points: 2,
        reason: `Contributed to Confluence doc "${p.title}" (Teamwork Graph)`
      });
    }
  });
  return { signals: signals.filter((s) => s.accountId), reason: '' };
}

/**
 * Look up the display names of the teams each person belongs to
 * (`atlassianUserInTeams`). Returns { [accountId]: ['Team A', ...] }.
 * Team `displayName` is the field used in Atlassian's own tutorial.
 */
export async function fetchTeamsForUsers(accountIds) {
  const ids = [...new Set((accountIds || []).filter(Boolean))].slice(0, 3);
  if (ids.length === 0) return {};

  const varDefs = ids.map((_, i) => `$u${i}: ID!`).join(', ');
  const fields = ids
    .map(
      (_, i) => `
    t${i}: atlassianUserInTeams(userId: $u${i}, first: 3) { edges { node { ... on AtlassianTeam { displayName } } } }`
    )
    .join('');
  const variables = {};
  ids.forEach((id, i) => {
    variables[`u${i}`] = `ari:cloud:identity::user/${id}`;
  });

  const { data } = await runGraphQuery(`query symphony_userTeams(${varDefs}) {${fields}\n}`, variables);
  if (!data) return {};

  const result = {};
  ids.forEach((id, i) => {
    const names = (data[`t${i}`]?.edges || [])
      .map((e) => e?.node?.displayName)
      .filter(Boolean);
    if (names.length) result[id] = names;
  });
  return result;
}

/**
 * Turn account IDs into display names using the Jira user API (as the current
 * user, so normal visibility rules apply). Returns { [accountId]: name }.
 */
export async function resolveDisplayNames(accountIds) {
  const unique = [...new Set((accountIds || []).filter(Boolean))].slice(0, 15);
  const entries = await Promise.all(
    unique.map(async (accountId) => {
      try {
        const res = await api.asUser().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
        if (!res.ok) return null;
        const user = await res.json();
        return user?.displayName ? [accountId, user.displayName] : null;
      } catch {
        return null;
      }
    })
  );
  return Object.fromEntries(entries.filter(Boolean));
}

/**
 * Related work for one Jira issue (`jiraWorkItemHierarchy`): parents, children,
 * blockers and linked items. Used by the issue panel.
 *
 * @returns {Promise<{available: boolean, related: Array<{id: string, title: string}>, reason: string}>}
 */
export async function fetchRelatedWorkItems(cloudId, issueId) {
  if (!cloudId || !issueId) {
    return { available: false, related: [], reason: 'Missing cloudId or issueId' };
  }
  const { data, reason } = await runGraphQuery(
    `query symphony_relatedWork($id: ID!) {
      jiraWorkItemHierarchy(id: $id, first: 10) {
        edges { node { ... on JiraWorkItem { id title } } }
      }
    }`,
    { id: `ari:cloud:jira:${cloudId}:issue/${issueId}` }
  );
  if (!data) return { available: false, related: [], reason };
  const related = (data.jiraWorkItemHierarchy?.edges || [])
    .map((e) => e?.node)
    .filter((n) => n?.id)
    .map((n) => ({ id: n.id, title: n.title || n.id }));
  return { available: true, related, reason: '' };
}
