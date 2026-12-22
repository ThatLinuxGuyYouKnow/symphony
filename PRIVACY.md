# Symphony Privacy Policy

_Last updated: December 22, 2026_

This policy explains what data the Symphony app ("Symphony", "the app", "we") handles, where that data is kept, and who can see it. Symphony is an Atlassian Forge app for Jira and Confluence. It can optionally connect to a Slack workspace.

## Who is responsible

Symphony is built and maintained by Alabi Ayobami. For privacy questions or data requests, email **arocket04@gmail.com**.

The site admin who installs Symphony decides whether to use it and whether to connect Slack. For the data in their Atlassian site and Slack workspace, the installing organization is responsible for meeting its own legal obligations.

## Where data lives

Symphony runs on Atlassian Forge, Atlassian's hosted app platform. Symphony has no servers or databases of its own.

- **Inside your installation:** everything Symphony stores is kept in Forge storage for that installation. Each site that installs Symphony has its own separate storage. Installations can't see each other's data.
- **Network access:** Symphony can only send data to Atlassian products and to Slack (`slack.com`, `*.slack.com`). The Forge manifest enforces this.
- **No developer copy:** the developer has no direct access to the data in your installation's storage.

## What Symphony stores

| Data | Contents | Where it comes from |
| --- | --- | --- |
| Engineering decisions | Title, decision text, owner name, channel name, keyword tags, Slack message link (when captured from Slack), source, and creation time | Slack (📌 reaction, `/decide`, `@Symphony decide`), the Symphony Hub form, the Rovo agent, or demo seed data |
| Slack settings | Slack bot token and default channel name | Entered by an admin in Symphony Hub |
| Slack signing secret | The secret used to verify that requests come from Slack | Entered by an admin. Stored in Forge's encrypted secret storage |

Symphony stores decision owners as **display names**, for example a Slack display name. It does not store Atlassian account IDs or email addresses.

## What Symphony reads but does not store

Symphony reads the following data when it needs to answer a question or build a context brief. It uses the data to form a response and does not keep it afterwards.

- **Jira:** issue summary, description and labels, plus the assignees, reporters, statuses and commenter names of similar issues.
- **Confluence:** search results, including page titles, excerpts, space names and authors.
- **Teamwork Graph:** Confluence page owners and contributors, the Atlassian teams a person belongs to, and the work items linked to a Jira issue. These queries run as the signed-in user, so they return only what that user can already see.
- **Slack:** the text and author of a message someone reacts to with 📌, user display names, channel names, message links, and the text of slash commands and mentions sent to Symphony.

## What Symphony writes or sends

- **Jira comments.** When a Jira issue is created, Symphony posts a comment with related decisions, docs, similar issues and suggested people. Anyone who can see the issue can see the comment.
- **Slack messages.** Symphony replies in Slack channels and threads with decision text, people's names, and Confluence page titles. Anyone in that channel can see the reply.

Symphony only sends data back to the Atlassian site and Slack workspace it is connected to.

## What Symphony does not do

- Symphony does not sell or rent data.
- It does not use data for advertising, profiling or analytics.
- It does not share data with any third party other than Slack. Slack receives data only when an admin connects a Slack workspace.
- It does not use your data to train AI models.

## Logs

Forge keeps app logs for troubleshooting, and the developer can see them. Symphony is written to log only operational details, such as event types (for example `app_mention`), error messages and failure reasons. It does not log message text, decision text or secrets.

## Security

- Every request from Slack is checked against the Slack signing secret before Symphony processes it. Requests that fail the check are rejected.
- The signing secret is kept in Forge's encrypted secret storage. Symphony Hub shows only a masked preview of the bot token.
- Symphony requests only the Atlassian and Slack permissions it needs. These permissions are listed in the app's `manifest.yml` and shown at install time.

## Keeping and deleting data

- **Decisions:** stored until the app is uninstalled. Symphony Hub has no button for deleting a single decision yet. To have specific decisions removed, email the address above.
- **Slack credentials:** stored until an admin replaces them or the app is uninstalled. To disconnect Slack completely, revoke the bot token in your Slack app settings or uninstall the Slack app.
- **Uninstalling:** when Symphony is uninstalled, its Forge storage is deleted under Atlassian's Forge data-retention rules.
- **Copies already posted:** comments Symphony has posted in Jira and messages it has posted in Slack stay in those products until someone deletes them there.

## Your rights

Depending on where you live, you may have the right to access, correct or delete personal data about you. Symphony stores personal data only inside the customer's own Forge installation, so contact the admin of the Atlassian site that installed Symphony first. You can also email the address above, and we'll help where we can.

## Changes

If this policy changes, the new version will be published in the Symphony repository with a new "Last updated" date.
