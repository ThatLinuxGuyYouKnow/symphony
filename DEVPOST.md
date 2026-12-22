# Symphony

**Every decision in tune, from Slack thread to Jira ticket.**

## Inspiration

Engineering teams make their most important decisions in Slack threads. Someone explains why the login endpoint returns 401 when a header is missing. Someone else moves rate limiting to Redis. A few people react with 👍, and the thread scrolls away.

Weeks later, a Jira ticket arrives about the same system. The engineer who picks it up has no idea a decision was ever made. They spend an hour reading code, or ask "does anyone know about this?" in a channel and hope the right person sees it. The knowledge existed. It just wasn't anywhere they could find it.

We wanted that knowledge to show up on its own: in the Jira ticket, in Rovo, and in Slack when someone asks a question.

## What it does

Symphony captures engineering decisions from Slack. When anyone asks a question, it answers with the decision, the person to check in with, and the original source.

**Capture decisions in Slack**
- React 📌 on any message. Symphony saves it as a decision, recording the author, the channel and a permalink, then confirms in the thread.
- `/decide Title | Decision | Owner` saves a decision in one line.
- `@Symphony decide …` saves a decision from a mention.

**Ask questions in Slack**
- `/bestperson why is the login route 401'ing?` replies in the channel with the relevant decisions and the best people to ask.

![/bestperson in Slack: Symphony returns the best people to ask and the decisions behind a login 401](https://raw.githubusercontent.com/ThatLinuxGuyYouKnow/symphony/main/demo/best-person-demo-image.png)

- `@Symphony where does rate limiting state live?` answers in the thread. The reply leads with the answer, then suggests who to follow up with, then links the source thread.

![@Symphony in a Slack thread: a direct answer (Redis sliding-window counters), who to check in with, and the source thread](https://raw.githubusercontent.com/ThatLinuxGuyYouKnow/symphony/main/demo/%40symphony-demo-image.png)

**Context in Jira issues**

The Jira integration is where captured knowledge pays off. A decision made in Slack shows up on the work that needs it.

- **Every new issue gets a context brief automatically.** When an issue is created, Symphony reads its summary, description and labels, searches for matching context, and posts a *Symphony Context Brief* comment. Nobody has to ask, search or remember. The brief contains:
  - **Best Person(s) to Ping:** the top engineers, each with the reason they're suggested;
  - **Relevant Engineering Decisions:** what was decided, by whom, in which channel, with a link to the Slack thread when it was captured from Slack;
  - **Related Confluence Docs;**
  - **Similar Historical Tickets:** earlier issues on the same topic, with their status and assignee.

![A new Jira issue, "Login page returning 401 error on token refresh", with Symphony's automatic context brief in the comments](https://raw.githubusercontent.com/ThatLinuxGuyYouKnow/symphony/main/demo/jira-issue-with-context-brief.png)

![The Symphony Context Brief: Maya Chen and Devon Okafor as the people to ping, plus the auth decision explaining the 401](https://raw.githubusercontent.com/ThatLinuxGuyYouKnow/symphony/main/demo/jira-context-brief-comment.png)

- **Decisions reach issues within seconds.** Pin a message in Slack, create an issue about the same topic, and the pinned decision is already in that issue's brief.
- **Past issues feed future answers.** Assignees of similar tickets, and people who commented on them, count toward the "best person" ranking. Each resolved issue makes future suggestions better.
- **The Symphony Context issue panel** shows the same context on any issue, including old issues created before Symphony was installed. The panel also:
  - shows related work from the Teamwork Graph: parents, children, blockers and linked items;
  - has **Post Brief to Comment**, which shares the context with everyone watching the issue;
  - has **Ask Symphony (Rovo)**, which opens the Rovo agent with the issue preloaded for follow-up questions.
- **Symphony Hub** is a Jira global page with:
  - a @bestperson simulator;
  - the full decision list;
  - a form for logging decisions by hand;
  - Slack setup.

**Rovo agent**
The **Symphony Context Guide** agent can search engineering context, find the best person for a topic and explain why, and record a new decision straight from a Rovo chat.

**How "best person" is chosen**
Symphony scores people on the signals it can see:
- They made a matching decision.
- They were assigned to a similar ticket, or commented on one.
- They authored, owned or contributed to a matching Confluence page.

The owner and contributor signals come from the Teamwork Graph. The top people are tagged with their Atlassian team. Every reason is shown, so you can see why someone was suggested.

## How we built it

Symphony is a single Atlassian Forge app built with UI Kit and JavaScript.

- **Slack → Forge web trigger.** Slack calls a Forge web trigger. It checks Slack's HMAC-SHA256 signature using a constant-time comparison and a 5-minute replay window, and it answers Slack within its 3-second limit. Slower work, such as searching, ranking and replying in threads, goes onto a Forge queue (`@forge/events`) and is handled by a consumer function. The consumer replies through Slack's `response_url` or `chat.postMessage`.
- **One context engine.** Slack, the Jira panel, the issue-created trigger and the Rovo actions all call the same `findEngineeringContext` function. It combines stored decisions, Confluence CQL search, and Jira JQL search for similar tickets.
- **Teamwork Graph.** We use Atlassian's curated queries:
  - `confluencePageOwners` and `confluencePageContributors` for ranking signals;
  - `atlassianUserInTeams` for team context;
  - `jiraWorkItemHierarchy` for related work in the issue panel.
- **Storage.** Decisions live in Forge Key-Value Storage. The Slack signing secret is stored with `kvs.setSecret`.
- **Rovo.** A `rovo:agent` module has three `action` modules, backed by the same engine.
- **Jira trigger.** An `avi:jira:created:issue` product trigger fetches each new issue through the Jira REST API, runs it through the context engine, and posts the brief as an Atlassian Document Format (ADF) comment, with headings, lists and links. The issue panel resolver uses the same engine and adds Teamwork Graph data for the signed-in user.

## Challenges we ran into

- **Slack's 3-second rule.** A slash command must be answered within 3 seconds, but searching Jira and Confluence can take longer. A Forge web trigger can't keep running after it responds, so we split the work: answer at once with "Symphony is searching…", queue the job, and have the consumer replace that message with the real answer.
- **Verifying Slack without locking ourselves out.** We made signature checking fail closed. If no secret is saved, every request is rejected, including Slack's own URL check. Early on that showed up as "Your URL didn't respond with the value of the challenge parameter", and we couldn't tell whether the secret was missing or wrong. We added logs that name the reason for each failure, without ever logging the secret. With them, we found the signing secret had been pasted into the bot token field.
- **The Teamwork Graph only works as a user.** The graph accepts only `asUser()` calls. Slack webhooks, queue consumers and triggers have no Atlassian user, so graph signals can't run there. We made graph enrichment strictly opt-in: it runs only in user contexts, and it falls back to the other signals if anything fails. A missing scope returns empty results instead of an error, which made "no data" and "no permission" look the same.
- **Small API surprises.** `@forge/events` v3 expects queued jobs wrapped as `{ body: … }`. Slack returns HTTP 200 even when a call fails, putting the error in `ok: false`. And Socket Mode, which we turned on by accident, hides the Request URL field completely.
- **Answers, not search results.** Our first Slack reply was a wall of every match. We rewrote it to lead with a direct answer, suggest who to check in with, link the source thread, and drop any match scoring under half of the top result.

## Accomplishments that we're proud of

- **📌 to Jira in seconds.** A team can capture a decision in Slack with one emoji, and the next Jira ticket on that topic shows it with no extra step.
- **Production-minded Slack handling.** Every request is signature-verified, Slack's retries are skipped so nothing is saved twice, and the bot answers instantly while the slow work runs in the background.
- **Explainable recommendations.** Symphony never just names a person. It says why: "made decision in #backend-arch…", "assigned to a related ticket…", "owns this Confluence doc…".
- **Four ways in, one source of truth.** Slack, the Jira issue panel, automatic issue comments and Rovo all share the same decisions and ranking.
- **Works without Slack.** Judges and new teams can seed demo decisions and use the @bestperson simulator in Symphony Hub with nothing to connect.

## What we learned

- **Forge covers more than we expected.** A web trigger, a queue, storage with secrets, Rovo agents and the Teamwork Graph were all available with no servers to run.
- **The Teamwork Graph is powerful but strict.** It only runs as a user, it needs a scope for every object type, and it fails silently when a scope is missing. Designing for "graph unavailable" from the start made the app sturdier.
- **Designing for Slack means designing for latency and retries.** The 3-second limit and automatic retries shape the whole architecture.
- **Answer first.** People want "it's in Redis, ask Devon", not a ranked list of every keyword match.

## What's next for Symphony

- **Natural-language answers with Forge LLMs.** We'd use Atlassian-hosted models to turn matched decisions into a one-line answer to the exact question, keeping today's format as the fallback.
- **Teamwork Graph in Slack.** We'd map Slack users to Atlassian accounts, so graph signals and team context also reach Slack answers.
- **Whole-thread capture.** A 📌 would summarize the entire Slack thread, not just one message.
- **Decision lifecycle.** Decisions could be marked as superseded, linked to the Jira issues they affect, and checked for duplicates when one is pinned twice.
- **Semantic search.** Embeddings would replace keyword matching, so "auth token expiry" also finds "JWT lifetime".
- **Per-project control.** Admins could choose which Jira projects get automatic context briefs.
- **Marketplace.** We'd publish Symphony so any team can install it.
