import { findEngineeringContext, saveDecision } from './services/contextEngine';

export async function searchContext(payload) {
  const query = payload?.query || '';
  const ctx = await findEngineeringContext(query);
  return {
    query,
    keywords: ctx.keywords,
    decisions: ctx.decisions,
    confluenceDocs: ctx.confluenceDocs,
    similarIssues: ctx.similarIssues
  };
}

export async function findBestPerson(payload) {
  const topic = payload?.topic || '';
  const ctx = await findEngineeringContext(topic);
  return {
    topic,
    bestPeople: ctx.bestPeople,
    supportingDecisions: ctx.decisions.map((d) => ({
      title: d.title,
      decidedBy: d.decidedBy,
      channel: d.channel
    }))
  };
}

export async function recordDecision(payload) {
  const saved = await saveDecision({
    title: payload?.title,
    decision: payload?.decision,
    decidedBy: payload?.decidedBy,
    channel: payload?.channel || '#engineering',
    tags: payload?.tags || '',
    source: 'rovo-agent'
  });
  return {
    status: 'saved',
    decision: saved
  };
}
