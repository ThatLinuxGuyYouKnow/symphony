import crypto from 'crypto';
import { Queue } from '@forge/events';
import {
  saveDecision,
  getSlackSigningSecret
} from './services/contextEngine';
import { toTags } from './services/slackService';

// Queue that the consumer function (slack-consumer.js) listens on.
// The key must match `queue:` in the manifest's consumer module.
const slackQueue = new Queue({ key: 'slack-queue' });

// Reject requests whose timestamp is older than this (replay protection).
const MAX_REQUEST_AGE_SECONDS = 60 * 5;

/**
 * Build the response object a Forge dynamic web trigger expects.
 * Header values must be arrays of strings.
 */
function jsonResponse(payload, statusCode = 200) {
  return {
    statusCode,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify(payload)
  };
}

/** Read a header value case-insensitively; Forge gives each header as an array. */
function getHeader(headers, name) {
  const key = Object.keys(headers || {}).find((k) => k.toLowerCase() === name);
  const value = key ? headers[key] : undefined;
  return String(Array.isArray(value) ? value[0] : value || '');
}

/**
 * Verify that a request really came from Slack, per
 * https://api.slack.com/authentication/verifying-requests-from-slack
 * Fails closed: no saved signing secret means every request is rejected.
 */
async function isValidSlackRequest(headers, rawBody) {
  // Each failure logs WHY (never the secret itself) so setup problems are easy to diagnose.
  const reject = (reason) => {
    console.warn(`[Symphony Slack WebTrigger] Signature check failed: ${reason}`);
    return false;
  };

  const signingSecret = await getSlackSigningSecret();
  if (!signingSecret) {
    return reject('no Signing Secret saved. Save it in Symphony Hub > Slack Setup.');
  }

  const timestamp = getHeader(headers, 'x-slack-request-timestamp');
  const signature = getHeader(headers, 'x-slack-signature');
  if (!timestamp || !signature) {
    return reject(`missing Slack headers (timestamp: ${Boolean(timestamp)}, signature: ${Boolean(signature)}).`);
  }

  // Block replays of old, captured requests.
  const ageSeconds = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(ageSeconds) || ageSeconds > MAX_REQUEST_AGE_SECONDS) {
    return reject(`request timestamp is ${Math.round(ageSeconds)}s old (limit ${MAX_REQUEST_AGE_SECONDS}s).`);
  }

  const expected =
    'v0=' +
    crypto
      .createHmac('sha256', signingSecret)
      .update(`v0:${timestamp}:${rawBody}`)
      .digest('hex');

  // timingSafeEqual throws on length mismatch, so compare lengths first.
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  return reject(
    `signature mismatch. Check the saved value is the Signing Secret (not Client Secret or Verification Token). Body length: ${rawBody.length}.`
  );
}

/**
 * Single entry point for everything Slack sends us. It must answer within
 * 3 seconds, so slow work is pushed onto a queue and done by slack-consumer.js:
 *  1) Slash commands (/bestperson, /decide)  - form-encoded body
 *  2) Events API (url_verification, app_mention, reaction_added) - JSON body
 */
export async function handler(req) {
  try {
    const headers = req?.headers || {};
    const rawBody = req?.body || '';

    // Authenticate first: anything unsigned or tampered with is rejected.
    if (!(await isValidSlackRequest(headers, rawBody))) {
      return jsonResponse({ ok: false, error: 'invalid signature' }, 401);
    }

    // Slack retries after 3s if we are slow; skip retries to avoid duplicate saves.
    if (getHeader(headers, 'x-slack-retry-num')) {
      return jsonResponse({ ok: true, skippedRetry: true });
    }

    const contentType = getHeader(headers, 'content-type').toLowerCase();

    // 1) SLASH COMMANDS -> application/x-www-form-urlencoded
    if (contentType.includes('application/x-www-form-urlencoded') || rawBody.includes('command=')) {
      const form = new URLSearchParams(rawBody);
      const command = form.get('command') || '';
      const text = (form.get('text') || '').trim();
      const userName = form.get('user_name') || 'Slack Engineer';
      const channelName = form.get('channel_name') ? `#${form.get('channel_name')}` : '#slack';

      if (command === '/decide') {
        // Format: /decide Title | Decision details | Optional Owner
        const parts = text.split('|').map((p) => p.trim()).filter(Boolean);
        const title = parts[0] || text.slice(0, 60) || 'Slack Engineering Decision';
        const decision = parts[1] || text;
        const decidedBy = parts[2] || userName;

        if (!text) {
          return jsonResponse({
            response_type: 'ephemeral',
            text: 'Usage: `/decide Title | Decision details | Optional Owner`'
          });
        }

        // A single storage write is fast enough to do inline.
        const saved = await saveDecision({
          title,
          decision,
          decidedBy,
          channel: channelName,
          tags: toTags(title),
          source: 'slack-command'
        });

        return jsonResponse({
          response_type: 'in_channel',
          text: `Saved engineering decision to Symphony: *${saved.title}* (Owner: ${saved.decidedBy} in ${saved.channel}). New Jira tickets on this topic will now surface this automatically.`
        });
      }

      // Default slash command: /bestperson <question>
      if (!text) {
        return jsonResponse({
          response_type: 'ephemeral',
          text: 'Ask a question! Example: `/bestperson why did login return 401?`'
        });
      }

      // Hand the search to the consumer, which replaces this message via response_url.
      // @forge/events v3: each job is wrapped as { body: {...} }; the consumer reads event.body.
      await slackQueue.push({
        body: {
          kind: 'bestperson',
          question: text,
          responseUrl: form.get('response_url') || ''
        }
      });
      return jsonResponse({
        response_type: 'in_channel',
        text: `:mag: Symphony is searching for: _${text}_`
      });
    }

    // 2) SLACK EVENTS API (JSON)
    const payload = rawBody ? JSON.parse(rawBody) : {};

    // One-off challenge Slack sends when you save the Request URL.
    if (payload.type === 'url_verification') {
      return jsonResponse({ challenge: payload.challenge });
    }

    const event = payload.event;
    if (!event) return jsonResponse({ ok: true });
    // Log only the event type (never message text) to help diagnose delivery issues.
    console.log(`[Symphony Slack WebTrigger] Received event: ${event.type}`);

    // A) @Symphony mention in a channel or thread -> handled in the background.
    if (event.type === 'app_mention') {
      await slackQueue.push({ body: { kind: 'mention', event } });
      return jsonResponse({ ok: true });
    }

    // B) 📌 reaction -> capture that message as a decision in the background.
    if (event.type === 'reaction_added' && event.reaction === 'pushpin' && event.item?.type === 'message') {
      await slackQueue.push({ body: { kind: 'pin', event } });
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    // Answer 200 so Slack does not keep retrying a failing request.
    console.error('[Symphony Slack WebTrigger] Error:', err);
    return jsonResponse({ ok: false, error: err.message }, 200);
  }
}
