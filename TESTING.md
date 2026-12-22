# Testing Symphony

This guide walks through every Symphony feature. **Parts 1–4 need no Slack connection.** Part 5 connects Slack, which is optional and takes about 15 minutes.

---

## Part 1: Install

1. Open the Symphony installation link from the submission and choose your Atlassian Cloud site.
2. Install it on **Jira**. If your site also has **Confluence**, install it there too. Confluence is optional, but with it Symphony can surface docs and doc owners.
3. Approve the requested permissions. If your organization manages app scopes, make sure the Teamwork Graph scopes (`read:graph:*`) are granted. A missing scope doesn't cause an error: Symphony just leaves the Teamwork Graph signals out.

**What it needs:** an Atlassian Cloud site with Jira, where you're an admin. A free developer site from [go.atlassian.com/cloud-dev](https://go.atlassian.com/cloud-dev) works.

> **Heads up:** after installation, Symphony posts a context comment on **every new Jira issue** on the site. We recommend testing on a demo site.

---

## Part 2: Seed the demo decisions

1. In Jira, open **Apps → Symphony Hub**.
2. Click **Seed Demo Slack Decisions**. You should see "Seeded 4 engineering decisions."
3. Open the **Engineering Decisions** tab. It lists these decisions:

| Decision | Owner | Channel |
| --- | --- | --- |
| Auth Login & Refresh Token Rotation (OAuth2 + Short-Lived JWT) | Maya Chen | #auth-platform |
| API Gateway Rate Limiting Backed by Redis Cluster | Devon Okafor | #backend-arch |
| Billing Webhook Idempotency & Dead-Letter Queue | Elena Rostova | #payments-eng |
| Frontend SSO Redirect Loop Fix on Safari ITP | Maya Chen | #frontend-infra |

Seeding only runs when no decisions exist yet. If you click it again, it reports "Decisions already exist."

---

## Part 3: The @bestperson Simulator (Slack, without Slack)

In **Symphony Hub → @bestperson Simulator**, ask any of these questions and click **Ask @bestperson**:

| Question | Expected top person | Why |
| --- | --- | --- |
| `Who knows about login 401 token errors?` | Maya Chen | She owns the auth/JWT decision, which explains the 401 cause |
| `Where does rate limiting state live?` | Devon Okafor | He made the Redis rate-limiting decision |
| `Who owns billing webhook retries?` | Elena Rostova | She made the idempotency and dead-letter queue decision |
| `Safari SSO redirect loop` | Maya Chen | She made the Safari ITP decision |

Every suggested person comes with the **reasons** they were chosen, plus the supporting decisions.

**Teamwork Graph check (optional).** Create a Confluence page about one of these topics, for example "Login token rotation runbook". Then ask the related question again. If the Teamwork Graph scopes are granted, the reasons include entries like "Owns Confluence doc … (Teamwork Graph)" or "Member of team … (Teamwork Graph)".

### Log a decision by hand
1. Open the **Log Decision** tab.
2. Fill in:
   - **Title:** `Use feature flags for checkout rollout`
   - **Decision:** `All checkout changes ship behind LaunchDarkly flags with a 10% canary.`
   - **Decided by:** `Sam Lee`
   - **Channel:** `#checkout`
   - **Tags:** `checkout, flags, rollout`
3. Click **Save Engineering Decision**.
4. Back in the simulator, ask `checkout rollout flags`. Sam Lee should come out on top.

---

## Part 4: Jira and Rovo

### Automatic context brief on new issues
1. Create a Jira issue in any project with the summary **`Login returns 401 after deploy`**.
2. Within a few seconds, a **Symphony** comment appears. It contains:
   - the best people to ask;
   - the relevant decisions, such as the X-Client-Version and clock-skew 401 rule;
   - any matching Confluence docs and similar issues.

### Symphony Context issue panel
1. Open the issue and click the **Symphony Context** panel.
2. The panel shows the people, decisions, docs and similar tickets.
3. The **Atlassian Teamwork Graph** box lists related work items, such as the parent, children, blockers and links. To see related work, link the issue to another issue first.
4. The panel has three buttons:
   - **Refresh** reloads the context.
   - **Post Brief to Comment** posts the brief again, on demand.
   - **Ask Symphony (Rovo)** opens the Rovo agent with the issue preloaded (this needs Rovo on your site).

### Rovo agent
Open Rovo chat and select the **Symphony Context Guide** agent, or use **Ask Symphony (Rovo)** from the panel. Try:
- `Who knows best about login and auth tokens?` The agent calls **Find Best Person** and explains why.
- `Find past engineering decisions about Redis` The agent calls **Search Engineering Context**.
- `Record a decision: we cap webhook retries at 3, decided by Elena Rostova in #payments-eng` The agent calls **Record Engineering Decision**. Afterwards, check the **Engineering Decisions** tab in the Hub to confirm it was saved.

---

## Part 5: Connect Slack (optional)

Each Symphony installation connects to its own Slack app. You'll need a Slack workspace where you can install apps. A free workspace works.

### 5.1 Create the Slack app
1. Go to [api.slack.com/apps](https://api.slack.com/apps) and click **Create New App**.
2. Under "From scratch", choose **Pick features**. Don't choose the AI agent or Starter app templates. Name the app `Symphony` and pick your workspace.
3. Open **Settings → Socket Mode** and make sure it's **off**. When Socket Mode is on, the Request URL fields disappear.

### 5.2 Add bot scopes
Open **OAuth & Permissions → Scopes → Bot Token Scopes** and add the following scopes:

| Scope | Used for |
| --- | --- |
| `commands` | `/bestperson` and `/decide` |
| `app_mentions:read` | Receiving `@Symphony` mentions |
| `chat:write` | Replying in channels and threads |
| `reactions:read` | Receiving 📌 reactions |
| `channels:history` | Reading the 📌 message in public channels |
| `groups:history` | Reading the 📌 message in private channels |
| `channels:read` | Turning channel IDs into names (public) |
| `groups:read` | Turning channel IDs into names (private) |
| `users:read` | Turning user IDs into display names |

### 5.3 Install the app and copy the credentials
1. On the **OAuth & Permissions** page, click **Install to Workspace**, then **Allow**.
2. Copy the **Bot User OAuth Token**. It starts with `xoxb-`. Don't use an `xoxp-` or `xapp-` token.
3. Open **Basic Information → App Credentials**, click **Show** next to **Signing Secret**, and copy it. Don't use the Client Secret or the Verification Token.

### 5.4 Save the credentials in Symphony
1. In Jira, go to **Apps → Symphony Hub → Slack Setup**.
2. Paste the bot token into **Slack Bot User OAuth Token** and the secret into **Slack Signing Secret**.
3. Click **Save Slack Settings**.
4. Check that the banner reads **Slack Connected (xoxb-...)**. It must start with `xoxb-`. Also check that the signing secret label ends in **"saved"**.
5. Copy the **Web Trigger URL** shown on this tab.

> Save the signing secret **before** you paste the URL into Slack. Symphony rejects any request it can't verify, including Slack's URL check.

### 5.5 Add the slash commands
Open **Slash Commands → Create New Command** and create two commands. Both use the Web Trigger URL as their Request URL.

| Command | Request URL | Short description | Usage hint |
| --- | --- | --- | --- |
| `/bestperson` | Web Trigger URL | Find who knows about a topic | `why does login return 401?` |
| `/decide` | Web Trigger URL | Save an engineering decision | `Title \| Decision \| Owner` |

### 5.6 Turn on events
1. Open **Event Subscriptions** and switch **Enable Events** on.
2. Paste the Web Trigger URL into **Request URL** and wait for **Verified**.
3. Under **Subscribe to bot events**, add `app_mention` and `reaction_added`.
4. Click **Save Changes**. If Slack shows a banner asking you to reinstall, click it. If the `xoxb-` token changes, paste the new one into Symphony Hub.

### 5.7 Invite the bot
In each channel you want to test in, run:
```
/invite @Symphony
```
Slash commands work in any channel, but mentions and 📌 only work in channels the bot has joined.

### 5.8 Try it
| In Slack | What should happen |
| --- | --- |
| `/decide Use Redis for sessions \| Cache user sessions in Redis with a 30-minute TTL \| Devon Okafor` | Symphony confirms in the channel. The decision appears in the Hub's **Engineering Decisions** tab. |
| `/bestperson why is the login route 401'ing?` | Symphony first replies "Symphony is searching…", then replaces that with the answer, who to check in with, and the source threads. |
| `@Symphony where does rate limiting state live?` (pick **Symphony** from the popup so it turns blue) | Symphony replies in the thread, leading with the Redis answer and suggesting Devon Okafor. |
| `@Symphony decide we deploy on Tuesdays only` | Symphony records the decision and confirms in the thread. |
| Post `We will move session storage to Redis to fix the logout bug`, then react with 📌 | Symphony replies "📌 Captured by Symphony!" in the thread. The decision appears in the Hub with a working link back to the message. |

**End-to-end check.** After the 📌 step, create a Jira issue called `Logout bug with session storage`. Its Symphony comment should include the decision you just pinned.

Replies that run in the background, such as `/bestperson` answers, mentions and 📌 captures, can take a few seconds.

---

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| Slack says "Your URL didn't respond with the value of the challenge parameter" | The signing secret isn't saved, or the wrong value was saved. Paste the **Signing Secret** into the Hub, save, then click **Retry**. |
| The Hub banner shows a token that doesn't start with `xoxb-` | A different value was pasted into the bot token field. Paste the **Bot User OAuth Token** instead. |
| No Request URL field in Slack | Socket Mode is on. Turn it off under **Settings → Socket Mode**. |
| `@Symphony` gets no reply | Check that `app_mention` is subscribed, the app was reinstalled after adding events, the bot is in the channel, and the mention is a real (blue) mention. |
| 📌 does nothing | Check that `reaction_added` is subscribed, the bot is in the channel, and the reaction is exactly `:pushpin:` 📌 (not 📍). |
| `/bestperson` stays on "Searching…" | Ask again. If it keeps happening, check the app logs. |
| No "(Teamwork Graph)" reasons | The `read:graph:*` scopes weren't granted, or no Confluence page matches the question. Symphony still works with its other signals. |
| No new-issue comment | Wait a few seconds and refresh the issue. The comment comes from a background trigger. |

App developers can see detailed logs with `forge logs -e <environment>`. Symphony logs why each Slack request is rejected and the exact error for any failed Slack API call.
