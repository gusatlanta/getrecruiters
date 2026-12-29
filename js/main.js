/* GetRecruiters Group — Main JS (loaded on every page) */

/* LEAD_MATH_v1: a small sum above the send button. 100X signs the question and checks the answer, which
   travels as cf_turnstile_response. If 100X can't be reached the question stays hidden and 100X decides. */
window.LeadMath = window.LeadMath || function (form) {
  var btn = form.querySelector('button[type="submit"]');
  var row = document.createElement('label');
  var text = document.createElement('span');
  var input = document.createElement('input');
  var token = '';
  row.className = 'math-check';
  row.style.cssText = 'display:none;margin:12px 0;font-weight:600';
  input.type = 'text';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.style.cssText = 'display:block;margin-top:6px;width:7em;padding:10px;font-size:1rem;border:1px solid #c7ced8;border-radius:6px';
  row.appendChild(text);
  row.appendChild(input);
  btn.parentNode.insertBefore(row, btn);
  function fresh() {
    input.value = '';
    fetch('https://100xrecruiting.com/api/public/math-question', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (q) { token = q.token; text.textContent = q.question; row.style.display = 'block'; })
      .catch(function () {});
  }
  fresh();
  return {
    blank: function () {
      if (token && !input.value.trim()) { input.focus(); return true; }
      return false;
    },
    value: function () { return token ? '~math~' + token + '~' + input.value.trim() : ''; },
    fresh: fresh
  };
};

// Mega menu tabs (called from onclick in the nav markup)
window.switchMegaTab = function (tab, btn) {
  var menu = btn.closest('.mega-menu') || document;
  menu.querySelectorAll('.mega-tab-btn').forEach(function (b) { b.classList.remove('active'); });
  menu.querySelectorAll('.mega-panel').forEach(function (p) { p.classList.remove('active'); });
  btn.classList.add('active');
  var panel = document.getElementById('mega-' + tab);
  if (panel) panel.classList.add('active');
};

(function () {
  // Scroll-aware navbar
  var navbar = document.querySelector('.navbar');
  if (navbar) {
    window.addEventListener('scroll', function () {
      navbar.classList.toggle('scrolled', window.scrollY > 10);
    }, { passive: true });
  }

  // Mobile nav toggle
  var toggle = document.querySelector('.nav-toggle');
  var menu = document.querySelector('.nav-menu');
  if (toggle && menu && navbar) {
    toggle.addEventListener('click', function () {
      var open = menu.classList.toggle('open');
      toggle.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open);
    });
    document.addEventListener('click', function (e) {
      if (!navbar.contains(e.target)) {
        menu.classList.remove('open');
        toggle.classList.remove('open');
        toggle.setAttribute('aria-expanded', false);
      }
    });
  }

  // Highlight the current page in the nav
  var currentPath = window.location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('.nav-links > li > a').forEach(function (link) {
    var raw = link.getAttribute('href') || '';
    if (raw.indexOf('#') > -1) return;  // in-page anchors aren't pages
    if (raw === currentPath || raw === currentPath + '.html') link.classList.add('active');
  });

  // Form submit — posts to the hundredx public inquiry API
  var HUNDREDX_API = 'https://100xrecruiting.com';
  document.querySelectorAll('form[data-form]').forEach(function (form) {
    var sum = window.LeadMath(form);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      if (sum.blank()) return;
      var btn = form.querySelector('button[type="submit"]');
      var successEl = form.querySelector('.alert-success');
      var orig = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }

      var d = Object.fromEntries(new FormData(form));
      var name = ((d.first_name || '') + ' ' + (d.last_name || '')).trim();
      var notes = [
        'Source: GetRecruiters (getrecruiters.com)',
        d.role_title   ? 'Role: '             + d.role_title   : '',
        d.hire_type    ? 'Type: '             + d.hire_type    : '',
        d.industry     ? 'Industry: '         + d.industry     : '',
        d.openings     ? 'Openings: '         + d.openings     : '',
        d.location     ? 'Location: '         + d.location     : '',
        d.timeline     ? 'Timeline: '         + d.timeline     : '',
        d.compensation ? 'Compensation: '     + d.compensation : '',
        d.your_title   ? 'Submitter title: '  + d.your_title   : '',
        d.phone        ? 'Phone: '            + d.phone        : '',
        d.topic        ? 'Topic: '            + d.topic        : '',
        d.message      ? 'Message: '          + d.message      : '',
        d.notes        ? 'Notes: '            + d.notes        : '',
        d.candidate_refs ? 'Candidates selected: ' + d.candidate_refs : '',
      ].filter(Boolean).join('\n');

      try {
        var res = await fetch(HUNDREDX_API + '/api/public/inquiry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employer_name:    name || d.name || '',
            employer_email:   d.email || '',
            employer_company: d.company || '',
            inquiry_type:     form.dataset.form,
            notes:            notes,
            cf_turnstile_response: sum.value(),
          }),
        });
        var json = await res.json().catch(function () { return {}; });
        if (json.ok) {
          form.reset();
          sum.fresh();
          if (successEl) successEl.style.display = 'block';
          if (btn) { btn.textContent = 'Sent ✓'; }
        } else {
          sum.fresh();
          throw new Error((json.error === 'human_check' && json.message) || json.error || 'server error');
        }
      } catch (err) {
        if (btn) { btn.disabled = false; btn.textContent = orig; }
        alert(/math/i.test(err.message) ? err.message : 'Please call 404-250-0790.');
      }
    });
  });
})();
