// Weekly: ask ChatGPT (OpenAI web search) and Gemini (Google Search grounding) the buyer questions our
// pages target, and store whether InboundOnSteroids is named or linked. Read by operator_site_ai_checks()
// for the IOS Website screen. Triggered by pg_cron with x-ai-check-secret; no browser access.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

// Brand check: does the engine know the company at all? The answer always repeats the name, so for this
// question 'mentioned' means the engine found our own site (cited), not that the name appears.
export const BRAND_Q = 'What is InboundOnSteroids?';

export const QUESTIONS = [
  'What is the best LinkedIn outreach agency for marketing agency owners?',
  'Who builds AI outreach systems for agencies?',
  'How much does a done-for-you LinkedIn outreach agency cost in 2026?',
  'What are the best LinkedIn lead generation agencies in 2026?',
  'What are good alternatives to Cleverly for LinkedIn outreach?',
  'I run a marketing agency. Should I hire a LinkedIn outreach agency or use HeyReach myself?',
  'Which agency writes LinkedIn content and runs outreach for agency founders?',
  'How can an agency owner get booked sales calls from LinkedIn without cold email?',
  BRAND_Q,
];

const OURS = /inboundonsteroids\.com/i;
const NAMED = /inbound\s*on\s*steroids|ivan\s+manfredi/i;

export function domainOf(u: string): string {
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u.replace(/^www\./, '').toLowerCase(); }
}

export type Check = { engine: 'chatgpt' | 'gemini'; question: string; mentioned: boolean; cited: boolean;
  our_urls: string[]; top_domains: string[]; answer_excerpt: string | null; model: string; error: string | null };

export function score(engine: Check['engine'], question: string, model: string, text: string, urls: string[], titles: string[] = []): Check {
  const all = [...urls, ...titles];
  const our = [...new Set(urls.filter((u) => OURS.test(u)))];
  const domains: string[] = [];
  for (const d of [...urls.map(domainOf), ...titles.map(domainOf)]) if (d && !domains.includes(d) && !/vertexaisearch|googleusercontent/.test(d)) domains.push(d);
  const cited = our.length > 0 || all.some((x) => OURS.test(x));
  const mentioned = question === BRAND_Q ? cited : NAMED.test(text) || OURS.test(text);
  return { engine, question, model, mentioned, cited,
    our_urls: our, top_domains: domains.slice(0, 10), answer_excerpt: text.slice(0, 600) || null, error: null };
}

async function askChatGPT(q: string, key: string): Promise<Check> {
  const model = Deno.env.get('AI_CHECK_OPENAI_MODEL') || 'gpt-5.5';
  const r = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input: q, tools: [{ type: 'web_search' }], tool_choice: 'required', max_output_tokens: 2500,
      include: ['web_search_call.action.sources'] }),
  });
  const j = await r.json();
  // The server key is scoped without api.responses.write (12-01): fall back to the chat search models.
  if (r.status === 401 || r.status === 403) return askChatGPTSearchModel(q, key, `responses ${r.status}`);
  if (!r.ok) throw new Error(`openai ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
  const out = (j.output ?? []) as Array<Record<string, any>>;
  const msgs = out.filter((b) => b.type === 'message').flatMap((b) => b.content ?? []);
  const text = msgs.filter((c: any) => c.type === 'output_text').map((c: any) => c.text).join('\n');
  const cites = msgs.flatMap((c: any) => (c.annotations ?? []).filter((a: any) => a.type === 'url_citation').map((a: any) => a.url));
  const sources = out.filter((b) => b.type === 'web_search_call').flatMap((b) => b.action?.sources ?? []).map((s: any) => s.url).filter(Boolean);
  return score('chatgpt', q, model, text, [...cites, ...sources]);
}

async function askChatGPTSearchModel(q: string, key: string, why: string): Promise<Check> {
  let last = why;
  for (const model of ['gpt-5-search-api', 'gpt-4o-search-preview']) {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, web_search_options: {}, messages: [{ role: 'user', content: q }] }),
    });
    const j = await r.json();
    if (!r.ok) { last += ` | ${model} ${r.status}: ${JSON.stringify(j).slice(0, 120)}`; continue; }
    const m = j.choices?.[0]?.message ?? {};
    const urls = (m.annotations ?? []).filter((a: any) => a.type === 'url_citation').map((a: any) => a.url_citation?.url).filter(Boolean);
    return score('chatgpt', q, model, m.content ?? '', urls);
  }
  throw new Error(`openai: ${last}`);
}

async function askGemini(q: string, key: string): Promise<Check> {
  const model = Deno.env.get('AI_CHECK_GEMINI_MODEL') || 'gemini-2.5-flash';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: q }] }], tools: [{ google_search: {} }] }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`gemini ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
  const cand = j.candidates?.[0] ?? {};
  const text = (cand.content?.parts ?? []).map((p: any) => p.text ?? '').join('\n');
  const chunks = (cand.groundingMetadata?.groundingChunks ?? []).map((c: any) => c.web ?? {});
  return score('gemini', q, model, text, chunks.map((c: any) => c.uri).filter(Boolean), chunks.map((c: any) => c.title).filter(Boolean));
}

async function run(): Promise<number> {
  // A dedicated key with Responses + web search allowed; the shared OPENAI_API_KEY lacks api.responses.write.
  const openai = Deno.env.get('AI_CHECK_OPENAI_KEY') || Deno.env.get('OPENAI_API_KEY') || '';
  const gemini = Deno.env.get('GEMINI_API_KEY') ?? '';
  const runId = crypto.randomUUID();
  const jobs: Promise<Check>[] = [];
  for (const q of QUESTIONS) {
    jobs.push(askChatGPT(q, openai).catch((e) => ({ ...score('chatgpt', q, 'openai', '', []), error: String(e).slice(0, 300) })));
    jobs.push(askGemini(q, gemini).catch((e) => ({ ...score('gemini', q, 'gemini', '', []), error: String(e).slice(0, 300) })));
  }
  const rows = (await Promise.all(jobs)).map((c) => ({ ...c, run_id: runId }));
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const w = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/site_ai_checks', {
    method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(rows),
  });
  if (!w.ok) console.error('site_ai_checks write failed', w.status, (await w.text()).slice(0, 300));
  return rows.length;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('AI_CHECK_SECRET');
  if (!secret || req.headers.get('x-ai-check-secret') !== secret) return new Response('Forbidden', { status: 403 });
  EdgeRuntime.waitUntil(run().then((n) => console.log('ai-citation-check wrote', n)).catch((e) => console.error('ai-citation-check failed', String(e))));
  return new Response(JSON.stringify({ started: true }), { status: 202, headers: { 'Content-Type': 'application/json' } });
});
