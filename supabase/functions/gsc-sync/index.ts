// Daily: pull Google Search Console queries for inboundonsteroids.com into site_search_queries.
// Auth = service account in Supabase secret GSC_SA_JSON (Ivan's GCP project, read-only use).
// Triggered by pg_cron with x-ai-check-secret (shared with ai-citation-check). Search Console data lags ~2-3 days,
// so each run re-pulls the last 10 days and upserts.
const SITE = 'https://inboundonsteroids.com/';

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function googleToken(sa: { client_email: string; private_key: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const enc = new TextEncoder();
  const head = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64url(enc.encode(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${head}.${claim}`)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }) });
  const j = await r.json();
  if (!r.ok) throw new Error(`google token ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
  return j.access_token;
}

async function run(days: number) {
  const sa = JSON.parse(Deno.env.get('GSC_SA_JSON') ?? '{}');
  const token = await googleToken(sa);
  const end = new Date(); const start = new Date(Date.now() - days * 86400000);
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const rows: Record<string, unknown>[] = [];
  for (let startRow = 0; startRow < 25000; startRow += 5000) {
    const r = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(SITE)}/searchAnalytics/query`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate: ymd(start), endDate: ymd(end), dimensions: ['date', 'query', 'page'], rowLimit: 5000, startRow, dataState: 'all' }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(`gsc ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
    const got = (j.rows ?? []) as Array<{ keys: string[]; clicks: number; impressions: number; position: number }>;
    for (const x of got) rows.push({ day: x.keys[0], query: x.keys[1], page: x.keys[2], clicks: x.clicks, impressions: x.impressions,
      position: x.position, synced_at: new Date().toISOString() });
    if (got.length < 5000) break;
  }
  if (rows.length) {
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const w = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/site_search_queries?on_conflict=day,query,page', {
      method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(rows),
    });
    if (!w.ok) throw new Error(`write ${w.status}: ${(await w.text()).slice(0, 200)}`);
  }
  return rows.length;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('AI_CHECK_SECRET');
  if (!secret || req.headers.get('x-ai-check-secret') !== secret) return new Response('Forbidden', { status: 403 });
  const days = Math.min(480, Math.max(1, Number(new URL(req.url).searchParams.get('days')) || 10));
  try {
    const n = await run(days);
    return new Response(JSON.stringify({ ok: true, rows: n, days }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error('gsc-sync failed', String(e));
    return new Response(JSON.stringify({ ok: false, error: String(e).slice(0, 400) }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
});
