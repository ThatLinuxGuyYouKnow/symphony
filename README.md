# Symphony

**Every decision in tune, from Slack thread to Jira ticket.**

Engineering decisions get made in Slack threads and then get lost. A month later, someone files a Jira ticket about the same system and asks around to find out who knows about it, and why it was built that way.

Symphony keeps those decisions. You capture a decision in Slack with a 📌 reaction or a slash command. When anyone asks a question in Slack, in Jira or in Rovo, Symphony answers with the decision, the person to talk to, and the original thread.

Symphony is an [Atlassian Forge](https://developer.atlassian.com/platform/forge/) app for Jira, with Confluence, Slack, Rovo and the Teamwork Graph.

---

## What it does

### In Slack
| Action | Result |
| --- | --- |
| `/bestperson why does login return 401?` | Replies in the channel with a direct answer, who to check in with, and the source threads. |
| `/decide Title \| Decision \| Owner` | Saves a decision to Symphony. |
| `@Symphony where does rate limiting state live?` | Answers in the thread. |
| `@Symphony decide we use Redis for sessions` | Saves a decision from a mention. |
| React 📌 on any message | Saves that message as a decision, with its author, channel and a permalink. Then confirms in the thread. |

Example reply:

> Moved rate-limiting state from in-memory node cache to Redis sliding-window counters (100 req/min per tenant).
>
> You might want to check in with **Devon Okafor** (made decision in #backend-arch: "API Gateway Rate Limiting Backed by Redis Cluster").
>
> *Threads & docs*
> • API Gateway Rate Limiting Backed by Redis Cluster — Devon Okafor, #backend-arch

### In Jira
- **Automatic context brief.** When a new issue is created, Symphony posts a comment that lists related decisions, Confluence docs, similar past tickets and the best people to ask.
- **Symphony Context issue panel.** The panel shows the same context on any issue. It also lists parent, child, blocking and linked work from the Teamwork Graph.
- **Symphony Hub global page** (Apps → Symphony Hub) has four parts:
  - a **@bestperson Simulator**, so you can try it without Slack;
  - the full list of decisions;
  - a form to log a decision by hand;
  - **Slack Setup**.

### In Rovo
The **Symphony Context Guide** agent has three actions:
- **Search Engineering Context:** finds decisions, Confluence docs and similar Jira issues.
- **Find Best Person:** recommends the right engineer and explains why.
- **Record Engineering Decision:** saves a decision straight from a Rovo chat.

---

## How "Best Person" is ranked

Every candidate gets points from these signals, which are added together:

| Signal | Source | Points |
| --- | --- | --- |
| Made a matching decision | Symphony decisions (Slack, Hub, Rovo) | 4 + match strength |
| Assigned to a similar ticket | Jira search | 3 |
| Owns a matching Confluence page | Teamwork Graph | 3 |
| Contributed to a matching Confluence page | Teamwork Graph | 2 |
| Authored a matching Confluence page | Confluence search | 2 |
| Commented on a similar ticket | Jira search | 1 |

Teamwork Graph signals are added only when an Atlassian user is signed in, which means in the Hub and the issue panel. The Teamwork Graph API only accepts calls made as a user (`asUser`). The top people are also tagged with their Atlassian team (`atlassianUserInTeams`).

Slack replies leave out weak matches: decisions and people that score under half of the top result are dropped.

---

## Architecture

```
Slack ──HTTPS──▶ Forge web trigger (slack-webtrigger.js)
                   │ 1. verify Slack signature (HMAC-SHA256, 5-min replay window)
                   │ 2. answer Slack within 3s
                   ▼
                 Forge queue (slack-queue) ──▶ slack-consumer.js
                                                 │ search + rank
                                                 ▼
                                       Slack response_url / chat.postMessage

Jira issue created ──▶ issue-created-trigger.js ──▶ context-brief comment
Jira UI (Hub, issue panel) ──▶ resolvers ──▶ contextEngine.js (+ teamworkGraph.js)
Rovo agent ──▶ rovo-actions.js ──▶ contextEngine.js
```

| File | Purpose |
| --- | --- |
| `src/services/contextEngine.js` | Decision storage, keyword search, Confluence and Jira search, Best Person ranking, Slack config |
| `src/services/teamworkGraph.js` | Teamwork Graph curated queries (page owners and contributors, user teams, issue hierarchy) |
| `src/services/slackService.js` | Slack API calls and reply formatting |
| `src/slack-webtrigger.js` | Slack entry point: signature check, slash commands, events |
| `src/slack-consumer.js` | Background worker for searches, mentions and 📌 captures |
| `src/issue-created-trigger.js` | Posts a context brief on new Jira issues |
| `src/rovo-actions.js` | Rovo agent actions |
| `src/frontend/main-ui-kit/` | UI Kit front ends (Hub and issue panel) |

Decisions are stored in Forge Key-Value Storage (`@forge/kvs`). The Slack signing secret is stored with `kvs.setSecret`.

---

## Setup

For a full walkthrough of every feature, with seeding, simulator questions, Slack scopes and troubleshooting, see **[TESTING.md](TESTING.md)**.

### Prerequisites
- Node.js and the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), with `forge login` done
- An Atlassian Cloud site with Jira. Confluence is optional but recommended.
- A Slack workspace where you can install apps. This is optional, because the Hub simulator works without Slack.

### 1. Deploy and install

```bash
npm install
forge register        # first time only, gives the app your own app ID
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira -e development
forge install --site <your-site>.atlassian.net --product confluence -e development
```

### 2. Try it without Slack
Open **Apps → Symphony Hub**:
1. Click **Seed Demo Slack Decisions**.
2. Open the **@bestperson Simulator** tab and ask "Who knows about login 401 token errors?"
3. Create a Jira issue such as "Login returns 401 after deploy". A Symphony context brief appears as a comment.

### 3. Connect Slack (optional)
1. At [api.slack.com/apps](https://api.slack.com/apps), choose **Create New App → Pick features** (from scratch).
2. Under **Settings → Socket Mode**, make sure Socket Mode is **off**.
3. Under **OAuth & Permissions → Bot Token Scopes**, add:
   `app_mentions:read`, `channels:history`, `channels:read`, `chat:write`, `commands`, `groups:history`, `groups:read`, `reactions:read`, `users:read`
4. Click **Install to Workspace**, then copy the **Bot User OAuth Token** (`xoxb-...`).
5. Under **Basic Information → App Credentials**, copy the **Signing Secret**.
6. In **Symphony Hub → Slack Setup**, paste the token and signing secret, then click **Save Slack Settings**. Copy the **Web Trigger URL** shown on that tab.
7. Under **Slash Commands**, create `/bestperson` and `/decide`, with the Web Trigger URL as the Request URL for both.
8. Under **Event Subscriptions**, turn events on and paste the same URL. Wait for **Verified**, then add the bot events `app_mention` and `reaction_added`. Save, and reinstall the app if Slack asks you to.
9. In each channel you want to use, run `/invite @Symphony`.

> Save the signing secret **before** you paste the URL into Slack. Symphony rejects every request it can't verify, including Slack's URL check.

---

## Security
- **Signed requests:** every Slack request is verified with Slack's signing secret, using a constant-time comparison and a 5-minute replay window. If no secret is saved, all requests are rejected.
- **Secret storage:** the signing secret is stored with `kvs.setSecret`. The UI only ever sees a masked bot token preview.
- **Duplicate retries:** Slack's automatic retries are ignored, so nothing is saved twice.
- **User permissions:** Teamwork Graph queries run as the current user, so results only show what that user can already see.
- **Narrow network access:** outbound network access is limited to `slack.com` and `*.slack.com`.

---

## Known limitations
- Decision matching uses keyword scoring, not semantic search.
- The Teamwork Graph API is in Preview. If an admin hasn't granted a graph scope, the graph returns empty results instead of an error, and Symphony falls back to its other signals.
- Slack users aren't mapped to Atlassian accounts, so Teamwork Graph signals don't apply to Slack replies.
- A 📌 reaction captures only the reacted-to message, not the whole thread. Reacting twice saves the decision twice.
- Seeded demo decisions have placeholder Slack links, so they show as plain text. Decisions captured from Slack link to the real message.
- The issue-created trigger comments on every new issue in every project.

---

## Legal
- [Privacy Policy](PRIVACY.md)
- [Terms of Service](TERMS.md)
