(function () {
  var form = document.getElementById("homeLead");
  if (!form) return;
  var question = document.getElementById("mathQuestion");
  var status = document.getElementById("leadStatus");
  var token = "";
  var turnstileSite = "";

  function loadQuestion() {
    token = "";
    question.textContent = "Loading the math question…";
    fetch("/api/math-question", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (q) {
        token = q.token || "";
        question.textContent = q.question || "Math question unavailable.";
        turnstileSite = q.turnstile_site_key || "";
        if (turnstileSite) mountTurnstile(turnstileSite);
      })
      .catch(function () {
        question.textContent = "The math question could not load.";
      });
  }

  function mountTurnstile(siteKey) {
    var box = document.getElementById("turnstileBox");
    if (!box || box.dataset.ready) return;
    box.hidden = false;
    box.dataset.ready = "1";
    var s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = function () {
      if (window.turnstile) window.turnstile.render(box, { sitekey: siteKey });
    };
    document.head.appendChild(s);
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    status.textContent = "";
    var data = Object.fromEntries(new FormData(form));
    var turnstile = "";
    var widget = document.querySelector("#turnstileBox [name='cf-turnstile-response']");
    if (widget) turnstile = widget.value || "";
    fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        company: data.company,
        name: data.name,
        email: data.email,
        phone: data.phone,
        role: data.role,
        answer: data.answer,
        token: token,
        turnstile: turnstile
      })
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (res.body && res.body.ok) {
          form.reset();
          status.textContent = "Saved. No email was sent.";
          loadQuestion();
        } else {
          status.textContent = (res.body && res.body.message) || "Could not save.";
          loadQuestion();
        }
      })
      .catch(function () {
        status.textContent = "Could not save.";
      });
  });

  loadQuestion();
})();
