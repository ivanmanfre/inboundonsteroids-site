/* LinkedIn Revenue Audit intake (/score/audit/ and /audit).
   Supports both default lead-magnet mode (kind='audit_lm') and post-call mode (?mode=call -> kind='audit_call').
   Prefills LinkedIn URL from ?li= when sent from a follow-up email or DM. */
(() => {
  const ready = () => {
    const R = window.RLS;
    if (!R) return;
    const $ = (s) => document.querySelector(s);
    const q = new URLSearchParams(location.search);
    const isCall = q.get('mode') === 'call';
    const preLi = q.get('li') || q.get('linkedin') || '';
    const preEmail = q.get('email') || '';

    const form = $('#audit-form');
    const li = $('#li');
    const email = $('#email');
    const cc = $('#cc_email');
    const liErr = $('#li-err');
    const emailErr = $('#email-err');
    const ccErr = $('#cc-err');
    const sendErr = $('#send-err');
    const btn = $('#audit-go');

    if (preLi && li) li.value = preLi;
    if (preEmail && email) email.value = preEmail;
    if (isCall) {
      const det = $('#call-details');
      if (det) { det.hidden = false; det.open = true; }
      const h1 = $('#audit-h1');
      if (h1) h1.innerHTML = '<span class="ln">Your LinkedIn</span><span class="ln"><span class="swipe">Revenue Audit</span></span><span class="ln">intake.</span>';
      const lede = $('#audit-lede');
      if (lede) lede.textContent = 'Add your deal size and close rate below. We read your last 60 days of LinkedIn engagers, Ivan reviews the numbers, and we send the finished audit to you and your team.';
      if (btn) btn.innerHTML = 'Build my Revenue Audit <i>→</i>';
    }

    const EMAIL_RX = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
    const clearErr = () => {
      liErr.textContent = ''; emailErr.textContent = ''; ccErr.textContent = ''; sendErr.textContent = '';
      li.removeAttribute('aria-invalid'); email.removeAttribute('aria-invalid');
    };
    li.addEventListener('input', clearErr);
    email.addEventListener('input', clearErr);

    const parseNum = (id) => {
      const el = $(id);
      if (!el) return undefined;
      const raw = String(el.value || '').replace(/[$,%\s,]/g, '').trim();
      if (!raw) return undefined;
      const n = Number(raw);
      return Number.isFinite(n) ? n : undefined;
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErr();

      const checked = R.checkLinkedin(li.value);
      if (checked.error) {
        liErr.textContent = checked.error;
        li.setAttribute('aria-invalid', 'true');
        li.focus();
        return;
      }

      const em = String(email.value || '').trim();
      if (!em || em.length > 254 || !EMAIL_RX.test(em)) {
        emailErr.textContent = 'Enter a valid email address so we can send your audit link.';
        email.setAttribute('aria-invalid', 'true');
        email.focus();
        return;
      }

      const ccVal = String((cc && cc.value) || '').trim();
      if (ccVal && (ccVal.length > 254 || !EMAIL_RX.test(ccVal))) {
        ccErr.textContent = 'Check that CC email address or leave it blank.';
        cc.focus();
        return;
      }

      const intake = {};
      const dv = parseNum('#deal_value');
      if (dv !== undefined) intake.deal_value_usd = dv;
      const cr = parseNum('#close_rate');
      if (cr !== undefined) intake.close_rate_pct = cr;
      const cm = parseNum('#calls_mo');
      if (cm !== undefined) intake.linkedin_calls_per_month = cm;
      const ar = parseNum('#annual_rev');
      if (ar !== undefined) intake.annual_revenue_usd = ar;
      const os = $('#outreach_status') && $('#outreach_status').value;
      if (os) intake.outreach_status = os;

      let sessionId = null;
      try { sessionId = localStorage.getItem('ios_sid') || null; } catch (_) { sessionId = null; }

      btn.disabled = true;
      btn.innerHTML = 'Starting audit...';
      try {
        const res = await fetch(R.SUBMIT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: isCall ? 'audit_call' : 'audit_lm',
            linkedin_url: checked.url,
            email: em,
            consent_nurture: true,
            session_id: sessionId,
            intake: Object.keys(intake).length ? intake : undefined,
            cc_email: ccVal || undefined,
          }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok || !out.token) {
          const msg = out.error === 'rate'
            ? 'You ran a few audits in the last hour. Wait a bit and try again.'
            : out.error === 'cc_email'
            ? 'Check that CC email address.'
            : 'Could not start the audit right now. Try again in a moment.';
          sendErr.textContent = msg;
          btn.disabled = false;
          btn.innerHTML = isCall ? 'Build my Revenue Audit <i>→</i>' : 'Run my Revenue Audit <i>→</i>';
          return;
        }
        try {
          sessionStorage.setItem('rls:' + out.token, JSON.stringify({
            slug: checked.slug,
            email: em,
            kind: out.kind || (isCall ? 'audit_call' : 'audit_lm'),
            over_cap: out.over_cap === true,
          }));
        } catch (_) { /* ok */ }
        location.href = '/score/r/?t=' + encodeURIComponent(out.token);
      } catch (_) {
        sendErr.textContent = 'Connection error. Please try again.';
        btn.disabled = false;
        btn.innerHTML = isCall ? 'Build my Revenue Audit <i>→</i>' : 'Run my Revenue Audit <i>→</i>';
      }
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
})();
