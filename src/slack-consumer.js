import {
  findEngineeringContext,
  saveDecision,
  getSlackConfig
} from './services/contextEngine';
import {
  formatSlackBlocks,
  postToResponseUrl,
  resolveChannelName,
  resolveSlackUserName,
  slackApi,
  toTags
} from './services/slackService';

/**
 * Queue consumer: does the slow work for Slack requests that the web trigger
 * has already acknowledged. Each queued job looks like `{ kind, ... }`.
 *
 * Jobs only come from our own web trigger (after signature verification),
 * so no further signature check is needed here.
 */

// Slash command: /bestperson <question>  -> replace the "Searching..." message.
async function handleBestPersonJob({ question, responseUrl }) {
  const ctx = await findEngineeringContext(question);
  const { text, blocks } = formatSlackBlocks(question, ctx);
  await postToResponseUrl(responseUrl, {
    response_type: 'in_channel',
    replace_original: true,
    text,
    blocks
  });
}

// @Symphony mention: either record a decision or answer a question in the thread.
async function handleMentionJob({ event }) {
  const { botToken } = await getSlackConfig();
  if (!botToken) {
    console.error('[Symphony Slack] app_mention received but no bot token is saved.');
    return;
  }

  // Strip the <@U123> mention tokens, leaving just the user's text.
  const cleanedText = String(event.text || '').replace(/<@[A-Z0-9]+>/g, '').trim();
  // Reply in the existing thread, or start one under the mentioning message.
  const threadTs = event.thread_ts || event.ts;
  const reply = (extra) =>
    slackApi('chat.postMessage', botToken, { channel: event.channel, thread_ts: threadTs, ...extra }, true);

  // "decide ..." or "record ..." (colon optional) captures a decision.
  const decideMatch = cleanedText.match(/^(decide|record)\b:?\s*/i);
  if (decideMatch) {
    const decisionBody = cleanedText.slice(decideMatch[0].length).trim();
    if (!decisionBody) {
      await reply({ text: 'Usage: `@Symphony decide <what was decided>`' });
      return;
    }
    const [authorName, channelName] = await Promise.all([
      resolveSlackUserName(botToken, event.user),
      resolveChannelName(botToken, event.channel)
    ]);
    const saved = await saveDecision({
      title: decisionBody.slice(0, 72),
      decision: decisionBody,
      decidedBy: authorName,
      channel: channelName,
      tags: toTags(decisionBody),
      source: 'slack-mention'
    });
    await reply({ text: `Recorded decision by *${saved.decidedBy}* in Symphony: "${saved.decision}"` });
    return;
  }

  // Otherwise treat the mention as a "best person" / context question.
  const question = cleanedText || 'recent engineering context';
  const ctx = await findEngineeringContext(question);
  const { text, blocks } = formatSlackBlocks(question, ctx);
  await reply({ text, blocks });
}

// 📌 reaction: capture the reacted-to message as a decision.
async function handlePinJob({ event }) {
  const { botToken } = await getSlackConfig();
  if (!botToken) {
    console.error('[Symphony Slack] reaction_added received but no bot token is saved.');
    return;
  }

  const channelId = event.item.channel;
  const msgTs = event.item.ts;
  // conversations.replies with limit=1 returns the message at `ts` (works for thread replies too).
  const replies = await slackApi('conversations.replies', botToken, {
    channel: channelId,
    ts: msgTs,
    limit: '1'
  });
  const msg = replies?.messages?.[0];
  if (!msg?.text) return;

  const [authorName, channelName, permalinkRes] = await Promise.all([
    resolveSlackUserName(botToken, msg.user),
    resolveChannelName(botToken, channelId),
    slackApi('chat.getPermalink', botToken, { channel: channelId, message_ts: msgTs })
  ]);
  const saved = await saveDecision({
    title: msg.text.slice(0, 75),
    decision: msg.text,
    decidedBy: authorName,
    channel: channelName,
    slackUrl: permalinkRes?.permalink || '',
    tags: toTags(msg.text),
    source: 'slack-pushpin'
  });
  await slackApi('chat.postMessage', botToken, {
    channel: channelId,
    thread_ts: msgTs,
    text: `📌 Captured by *Symphony*! Decision logged under *${saved.decidedBy}* (${saved.channel}) and now indexed for Jira issues & Rovo.`
  }, true);
}

/** Forge calls this once per queued job; the job data is in `event.body`. */
export async function handler(event) {
  const job = event?.body || {};
  try {
    if (job.kind === 'bestperson') return await handleBestPersonJob(job);
    if (job.kind === 'mention') return await handleMentionJob(job);
    if (job.kind === 'pin') return await handlePinJob(job);
    console.error('[Symphony Slack Consumer] Unknown job kind:', job.kind);
  } catch (err) {
    console.error('[Symphony Slack Consumer] Error:', err);
    // Tell the Slack user instead of leaving "Searching..." hanging forever.
    if (job.kind === 'bestperson') {
      await postToResponseUrl(job.responseUrl, {
        response_type: 'ephemeral',
        replace_original: true,
        text: 'Symphony hit an error while searching. Please try again.'
      }).catch(() => {});
    }
  }
}
