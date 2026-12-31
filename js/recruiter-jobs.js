/* Recruiter job search. Results come from the live /api/jobs search. */
(function () {
  var grid = document.getElementById("jobGrid");
  var count = document.getElementById("jobCount");
  var form = document.getElementById("jobSearch");
  if (!grid) return;

  function esc(s) {
    return String(s || "").replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function params() {
    return new URLSearchParams(location.search);
  }

  function card(job) {
    var url = /^https:\/\//.test(job.source_url) ? job.source_url : "#";
    return '<article class="job-card">' +
      "<h2>" + esc(job.title) + "</h2>" +
      '<p class="job-co">' + esc(job.company) + "</p>" +
      '<p class="job-meta">' + esc(job.place || job.location) + "</p>" +
      (job.posted_date ? '<p class="job-meta">Posted ' + esc(job.posted_date) + "</p>" : "") +
      '<p class="job-meta">Source: <a class="job-source" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(job.source) + "</a></p>" +
      "</article>";
  }

  function showEmpty() {
    count.textContent = "";
    grid.innerHTML = '<p class="no-matches">No matches. <a href="https://100xrecruiting.com/client/signup">Sign up</a></p>';
  }

  function run() {
    var q = params();
    var title = (q.get("title") || "").trim();
    var loc = (q.get("loc") || "").trim();
    if (form) {
      form.title.value = title;
      form.loc.value = loc;
    }
    if (!title) {
      showEmpty();
      return;
    }
    count.textContent = "Searching live jobs…";
    fetch("/api/jobs?title=" + encodeURIComponent(title) + "&loc=" + encodeURIComponent(loc))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var jobs = data.jobs || [];
        if (!jobs.length) {
          showEmpty();
          return;
        }
        count.textContent = jobs.length + (jobs.length === 1 ? " job" : " jobs");
        grid.innerHTML = jobs.map(card).join("");
      })
      .catch(function () {
        count.textContent = "";
        grid.innerHTML = '<p class="no-matches">No matches. <a href="https://100xrecruiting.com/client/signup">Sign up</a></p>';
      });
  }

  if (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var next = new URLSearchParams();
      next.set("title", form.title.value.trim());
      next.set("loc", form.loc.value.trim());
      location.search = next.toString();
    });
  }
  run();
})();
