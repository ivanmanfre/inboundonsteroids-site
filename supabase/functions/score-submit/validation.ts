// Input validation for the Revenue Line Score submit endpoint.
// normalizeLinkedinUrl is a TS port of score_sources.normalize_linkedin_url (Python); keep them in step.

const HOST_RX = /^(?:www\.|[a-z]{1,3}\.)?linkedin\.com$/i;
const SLUG_RX = /^[^\s/?#]+$/;
const UUID_RX = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const EMAIL_RX = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const MAX_URL = 300;

// Python urllib.parse.unquote: %XX runs are decoded as UTF-8 with U+FFFD for bad bytes, never an exception.
function unquote(s: string): string {
  const enc = new TextEncoder();
  const out: number[] = [];
  for (let i = 0; i < s.length;) {
    if (s[i] === '%' && /^[0-9a-fA-F]{2}$/.test(s.slice(i + 1, i + 3))) { out.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 3; continue; }
    const cp = s.codePointAt(i)!;
    out.push(...enc.encode(String.fromCodePoint(cp)));
    i += cp > 0xffff ? 2 : 1;
  }
  return new TextDecoder().decode(new Uint8Array(out));
}

// Python urllib.parse.quote (safe='/'): leaves letters, digits and _.-~ ; everything else percent-encoded as UTF-8.
function quote(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

export function normalizeLinkedinUrl(raw: unknown): [string, string] | null {
  let text = String(raw ?? '').trim();
  if (!text || text.length > MAX_URL) return null;
  text = text.replace(/[\t\r\n]/g, '');
  if (!text.includes('://')) text = 'https://' + text;
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]*)([^?#]*)/.exec(text);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  if (scheme !== 'http' && scheme !== 'https') return null;
  const hostPort = m[2].slice(m[2].lastIndexOf('@') + 1);
  const host = hostPort.replace(/:\d*$/, '').toLowerCase();
  if (!HOST_RX.test(host)) return null;
  // urlparse splits `;params` off the last path segment only
  let path = m[3];
  const semi = path.indexOf(';', path.lastIndexOf('/') + 1);
  if (semi >= 0) path = path.slice(0, semi);
  const parts = path.split('/').filter(p => p);
  if (parts.length < 2 || parts[0].toLowerCase() !== 'in') return null;
  const slug = unquote(parts[1]).normalize('NFC').trim().toLowerCase();
  if (!slug || !SLUG_RX.test(slug)) return null;
  return [slug, `https://www.linkedin.com/in/${quote(slug)}/`];
}

const ENUMS = {
  revenue: ['under_10k', '10k_30k', '30k_100k', 'over_100k'],
  team: ['solo', '2_5', '6_20', 'over_20'],
  source: ['referrals', 'outbound', 'content', 'ads', 'mixed'],
  goal: ['more_calls', 'steadier_pipeline', 'less_founder_time', 'grow_team'],
} as const;

const KINDS = ['score', 'audit_lm', 'audit_call'] as const;
export type RunKind = typeof KINDS[number];
const OUTREACH_STATUS = ['no', 'sometimes', 'process'] as const;

export type AuditIntake = {
  deal_value_usd?: number;
  monthly_retainer_usd?: number;
  avg_months?: number;
  close_rate_pct?: number;
  linkedin_calls_per_month?: number;
  outreach_status?: typeof OUTREACH_STATUS[number];
  annual_revenue_usd?: number;
  sales_contact_name?: string;
};

export type Submission = {
  slug: string; url: string; email: string; website: string | null;
  answers: Record<string, string>; consent: boolean; session: string | null;
  kind: RunKind; intake: AuditIntake | null; cc_email: string | null;
};
export type Validated = { value: Submission } | { error: 'linkedin_url' | 'email' | 'answers' | 'kind' | 'cc_email' };

function boundedNum(x: unknown, min: number, max: number): number | undefined {
  if (typeof x === 'boolean' || x === null || x === undefined || x === '') return undefined;
  const n = typeof x === 'number' ? x : Number(String(x).replace(/[$,%\s,]/g, ''));
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  return Math.round(n * 100) / 100;
}

function parseIntake(raw: unknown): AuditIntake | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const out: AuditIntake = {};
  const dv = boundedNum(o.deal_value_usd, 500, 5_000_000);
  if (dv !== undefined) out.deal_value_usd = dv;
  const mr = boundedNum(o.monthly_retainer_usd, 200, 500_000);
  if (mr !== undefined) out.monthly_retainer_usd = mr;
  const am = boundedNum(o.avg_months, 1, 120);
  if (am !== undefined) out.avg_months = am;
  const cr = boundedNum(o.close_rate_pct, 1, 100);
  if (cr !== undefined) out.close_rate_pct = cr;
  const lc = boundedNum(o.linkedin_calls_per_month, 0, 500);
  if (lc !== undefined) out.linkedin_calls_per_month = lc;
  const ar = boundedNum(o.annual_revenue_usd, 10_000, 500_000_000);
  if (ar !== undefined) out.annual_revenue_usd = ar;
  if (typeof o.outreach_status === 'string' && (OUTREACH_STATUS as readonly string[]).includes(o.outreach_status)) {
    out.outreach_status = o.outreach_status as typeof OUTREACH_STATUS[number];
  }
  if (typeof o.sales_contact_name === 'string') {
    const nm = o.sales_contact_name.trim().slice(0, 80);
    if (nm) out.sales_contact_name = nm;
  }
  return Object.keys(out).length ? out : null;
}

export function validateSubmission(input: unknown): Validated {
  const v = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const rawKind = v.kind === undefined || v.kind === null || v.kind === '' ? 'score' : v.kind;
  if (typeof rawKind !== 'string' || !(KINDS as readonly string[]).includes(rawKind)) return { error: 'kind' };
  const kind = rawKind as RunKind;

  const li = typeof v.linkedin_url === 'string' ? normalizeLinkedinUrl(v.linkedin_url) : null;
  if (!li) return { error: 'linkedin_url' };
  const email = typeof v.email === 'string' ? v.email.trim() : '';
  if (!email || email.length > 254 || !EMAIL_RX.test(email)) return { error: 'email' };

  const a = (v.answers && typeof v.answers === 'object' && !Array.isArray(v.answers) ? v.answers : {}) as Record<string, unknown>;
  const answers: Record<string, string> = {};
  if (kind === 'score') {
    for (const k of Object.keys(ENUMS) as (keyof typeof ENUMS)[]) {
      const x = a[k];
      if (typeof x !== 'string' || !(ENUMS[k] as readonly string[]).includes(x)) return { error: 'answers' };
      answers[k] = x;
    }
  } else {
    for (const k of Object.keys(ENUMS) as (keyof typeof ENUMS)[]) {
      const x = a[k];
      if (typeof x === 'string' && (ENUMS[k] as readonly string[]).includes(x)) answers[k] = x;
    }
  }

  let cc_email: string | null = null;
  if (v.cc_email !== undefined && v.cc_email !== null && String(v.cc_email).trim() !== '') {
    const cc = typeof v.cc_email === 'string' ? v.cc_email.trim() : '';
    if (!cc || cc.length > 254 || !EMAIL_RX.test(cc)) return { error: 'cc_email' };
    cc_email = cc;
  }

  const intake = kind === 'score' ? null : parseIntake(v.intake);

  // The website is optional context: anything unusable is dropped, never a reason to refuse the submission.
  let website: string | null = null;
  if (typeof v.website === 'string') {
    const w = v.website.trim();
    if (w && w.length <= 200) {
      try { const u = new URL(w); if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname) website = w; } catch (_) { /* dropped */ }
    }
  }
  const session = typeof v.session_id === 'string' && UUID_RX.test(v.session_id) ? v.session_id : null;
  return { value: { slug: li[0], url: li[1], email, website, answers, consent: v.consent_nurture === true, session, kind, intake, cc_email } };
}
