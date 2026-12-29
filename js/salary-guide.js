/* GetRecruiters Group — salary guide page: saves the request, then shows the download */
(function () {
  var API = 'https://100xrecruiting.com/api/public/salary-guide';
  var LABEL = 'Download the Salary Guide →';
  var form = document.getElementById('guide-form');
  if (!form) return;
  var err = document.getElementById('g-err');
  var btn = document.getElementById('g-go');

  var sum = window.LeadMath ? window.LeadMath(form) : null;

  function fail(message) {
    btn.disabled = false;
    btn.textContent = LABEL;
    err.textContent = message;
    err.hidden = false;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var data = {};
    new FormData(form).forEach(function (v, k) { data[k] = String(v); });
    if (!data.name.trim() || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(data.email.trim()) || !data.company.trim()) {
      err.textContent = 'Please add your name, work email and company.';
      err.hidden = false;
      return;
    }
    if (sum && sum.blank()) return;
    if (sum) data.cf_turnstile_response = sum.value();
    btn.disabled = true;
    btn.textContent = 'One moment…';
    err.hidden = true;
    fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (d) {
        if (!d.ok) {
          if (sum) sum.fresh();
          fail(d.reason === 'math' ? d.message : 'Please call 404-250-0790.');
          return;
        }
        form.hidden = true;
        document.getElementById('g-done').hidden = false;
      })
      .catch(function () { fail('Please call 404-250-0790.'); });
  });
})();
