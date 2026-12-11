/* LinkedIn Revenue Audit intake (/score/audit/ and /audit).
   Step 1: single URL bar + live animated 60-day audit replay card.
   Step 2: smooth 2-step progressive sheet (Email -> Optional Deal Math / Post-call fields on ?mode=call). */
(() => {
  const ready = () => {
    const R = window.RLS;
    if (!R) return;
    const $ = (s) => document.querySelector(s);
    const $$ = (s) => [...document.querySelectorAll(s)];
    const q = new URLSearchParams(location.search);
    const isCall = q.get('mode') === 'call';
    const preLi = q.get('li') || q.get('linkedin') || '';
    const preEmail = q.get('email') || '';

    const hero = $('#audit-hero');
    const step1 = $('#audit-step1');
    const form = $('#audit-form');
    const li = $('#li');
    const liShow = $('#li-show');
    const liErr = $('#li-err');
    const email = $('#email');
    const emailErr = $('#email-err');
    const cc = $('#cc_email');
    const ccErr = $('#cc-err');
    const sendErr = $('#send-err');
    const btn = $('#audit-go');
    const backBtn = $('#a-back');
    const skipBtn = $('#a-skip');
    const next0Btn = $('#a-next0');
    const countEl = $('#a-count');
    const pips = $$('#a-pips li');
    const slides = $$('[data-astep]');

    let checkedUrl = null;
    let curStep = 0;

    if (isCall) {
      const cf = $('#call-fields');
      if (cf) cf.hidden = false;
      const h1 = $('#audit-h1');
      if (h1) h1.innerHTML = '<span class="ln">YOUR LINKEDIN</span><span class="ln"><span class="swipe">REVENUE AUDIT</span></span><span class="ln">INTAKE.</span>';
      const lede = $('#audit-lede');
      if (lede) lede.textContent = 'Paste your LinkedIn and deal numbers. We audit 60 days of engagers, Ivan reviews the math, and we send the finished audit to your team.';
      if (btn) btn.innerHTML = 'Build my Revenue Audit <i>→</i>';
      if (skipBtn) skipBtn.hidden = true;
    }

    const EMAIL_RX = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
    const clearErr = () => {
      liErr.textContent = ''; emailErr.textContent = ''; ccErr.textContent = ''; sendErr.textContent = '';
      li.removeAttribute('aria-invalid'); email.removeAttribute('aria-invalid');
    };
    li.addEventListener('input', clearErr);
    email.addEventListener('input', clearErr);

    const setSlide = (idx) => {
      curStep = idx;
      slides.forEach((s, i) => { s.hidden = i !== idx; });
      if (backBtn) backBtn.hidden = idx === 0;
      if (countEl) countEl.textContent = `${idx + 1} OF ${slides.length}`;
      pips.forEach((p, i) => {
        p.classList.toggle('done', i < idx);
        p.classList.toggle('now', i === idx);
      });
      const focusTarget = idx === 0 ? email : $('#deal_value');
      if (focusTarget) setTimeout(() => focusTarget.focus(), 60);
    };

    const openStep2 = (checked) => {
      checkedUrl = checked;
      liShow.textContent = checked.slug ? `linkedin.com/in/${checked.slug}` : checked.url;
      step1.hidden = true;
      form.hidden = false;
      hero.classList.add('at2');
      setSlide(0);
    };

    if (preEmail && email) email.value = preEmail;
    if (preLi && li) {
      li.value = preLi;
      const preCheck = R.checkLinkedin(preLi);
      if (!preCheck.error) openStep2(preCheck);
    }

    step1.addEventListener('submit', (e) => {
      e.preventDefault();
      clearErr();
      const checked = R.checkLinkedin(li.value);
      if (checked.error) {
        liErr.textContent = checked.error;
        li.setAttribute('aria-invalid', 'true');
        li.focus();
        return;
      }
      openStep2(checked);
    });

    $('#li-change').addEventListener('click', () => {
      form.hidden = true;
      step1.hidden = false;
      hero.classList.remove('at2');
      li.focus();
      li.select();
    });

    const validateEmail = () => {
      clearErr();
      const em = String(email.value || '').trim();
      if (!em || em.length > 254 || !EMAIL_RX.test(em)) {
        emailErr.textContent = 'Enter a valid email address so we can send your audit link.';
        email.setAttribute('aria-invalid', 'true');
        email.focus();
        return null;
      }
      return em;
    };

    next0Btn.addEventListener('click', () => {
      if (validateEmail()) setSlide(1);
    });
    email.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (validateEmail()) setSlide(1);
      }
    });
    backBtn.addEventListener('click', () => setSlide(Math.max(0, curStep - 1)));

    const parseNum = (id) => {
      const el = $(id);
      if (!el) return undefined;
      const raw = String(el.value || '').replace(/[$,%\s,]/g, '').trim();
      if (!raw) return undefined;
      const n = Number(raw);
      return Number.isFinite(n) ? n : undefined;
    };

    const submitAudit = async (skipNumbers) => {
      clearErr();
      const checked = checkedUrl || R.checkLinkedin(li.value);
      if (!checked || checked.error) {
        form.hidden = true; step1.hidden = false; hero.classList.remove('at2');
        liErr.textContent = (checked && checked.error) || 'Enter a LinkedIn profile link.';
        li.focus();
        return;
      }
      const em = validateEmail();
      if (!em) { setSlide(0); return; }

      const ccVal = String((cc && cc.value) || '').trim();
      if (ccVal && (ccVal.length > 254 || !EMAIL_RX.test(ccVal))) {
        ccErr.textContent = 'Check that CC email address or leave it blank.';
        cc.focus();
        return;
      }

      const intake = {};
      if (!skipNumbers) {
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
      }

      let sessionId = null;
      try { sessionId = localStorage.getItem('ios_sid') || null; } catch (_) { sessionId = null; }

      btn.disabled = true;
      if (skipBtn) skipBtn.disabled = true;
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
          if (skipBtn) skipBtn.disabled = false;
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
        if (skipBtn) skipBtn.disabled = false;
        btn.innerHTML = isCall ? 'Build my Revenue Audit <i>→</i>' : 'Run my Revenue Audit <i>→</i>';
      }
    };

    form.addEventListener('submit', (e) => { e.preventDefault(); submitAudit(false); });
    if (skipBtn) skipBtn.addEventListener('click', () => submitAudit(true));

    const toTop = $('#audit-to-top');
    if (toTop) {
      toTop.addEventListener('click', (e) => {
        e.preventDefault();
        scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => li.focus(), 420);
      });
    }

    /* ---------- Live animated audit preview card ---------- */
    const card = $('#audit-preview');
    const feed = $('#ap-feed');
    const countNum = $('#ap-count');
    const pctNum = $('#ap-pct');
    const bar = $('#ap-bar');
    const statusEl = $('#ap-status');
    const buyerRows = $$('#ap-buyers li');
    const revEl = $('#ap-rev');

    const LINES = [
      'Read 30 original posts from the last 60 days',
      'Deduplicated 503 unique engagers',
      'Filtered 392 agency peers & non-buyers',
      'Matched 111 real ICP buyers in likes & comments',
      'Ranked 3 commenters ready to message today',
      'Priced Year 1 pipeline from measured cohorts',
    ];

    if (card && feed) {
      feed.innerHTML = LINES.map((txt) => `<li><i></i><span>${txt}</span></li>`).join('');
      const lis = [...feed.children];

      const setInstant = () => {
        lis.forEach((l) => l.classList.add('on'));
        countNum.textContent = '111';
        pctNum.textContent = '22%';
        bar.classList.add('on');
        buyerRows.forEach((b) => b.classList.add('on'));
        revEl.classList.add('on');
        card.classList.add('done');
        statusEl.textContent = 'COMPLETE';
      };

      if (R.still()) {
        setInstant();
      } else {
        const countUp = (el, to, suffix, dur) => {
          const t0 = performance.now();
          const tick = (now) => {
            const p = Math.min(1, (now - t0) / dur);
            const eased = 1 - Math.pow(2, -10 * p);
            el.textContent = Math.round(to * eased) + suffix;
            if (p < 1) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        };

        const runCycle = () => {
          card.classList.remove('done', 'fade');
          statusEl.textContent = 'SCANNING';
          feed.style.transform = 'none';
          lis.forEach((l) => l.classList.remove('on'));
          buyerRows.forEach((b) => b.classList.remove('on'));
          bar.classList.remove('on');
          revEl.classList.remove('on');
          countNum.textContent = '0';
          pctNum.textContent = '0%';

          lis.forEach((el, i) => {
            setTimeout(() => {
              el.classList.add('on');
              const over = el.offsetTop + el.offsetHeight - feed.parentElement.clientHeight + 4;
              if (over > 0) feed.style.transform = `translate3d(0, ${-over}px, 0)`;
              if (i === 3) {
                countUp(countNum, 111, '', 900);
                countUp(pctNum, 22, '%', 900);
                bar.classList.add('on');
              }
              if (i === 4) {
                buyerRows.forEach((b, k) => setTimeout(() => b.classList.add('on'), k * 140));
              }
              if (i === 5) {
                setTimeout(() => {
                  revEl.classList.add('on');
                  card.classList.add('done');
                  statusEl.textContent = 'COMPLETE';
                }, 260);
              }
            }, 320 + i * 760);
          });

          setTimeout(() => {
            card.classList.add('fade');
            setTimeout(runCycle, 650);
          }, 320 + LINES.length * 760 + 4200);
        };
        runCycle();
      }
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
})();
