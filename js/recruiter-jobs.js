/* Recruiter jobs board. Jobs live in data/recruiter-jobs.json. */
(function () {
  var grid = document.getElementById("jobGrid");
  var count = document.getElementById("jobCount");
  var place = document.getElementById("jobPlace");
  if (!grid) return;

  function esc(s) {
    return String(s || "").replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function today() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function shortLocation(job) {
    var loc = String(job.location || "");
    if (job.place === "Atlanta") return "Atlanta";
    if (/remote/i.test(loc) || job.place === "Remote") return "Remote, United States";
    return loc;
  }

  function letter(job) {
    var who = job.hiring_manager_name || "Hiring team";
    var lines = [
      "Hi " + who + ",",
      "",
      "I saw the " + job.title + " job at " + job.company + ". I hire people for a living, and I want to do that work on your team.",
      "",
      "Job page: " + job.source_url,
      "",
      "Can we talk this week?",
      "",
      "Thank you"
    ];
    return lines.join("\n");
  }

  function gmailLink(job) {
    var subject = "Recruiter job at " + job.company;
    var params = new URLSearchParams();
    params.set("view", "cm");
    params.set("fs", "1");
    if (job.hiring_manager_email) params.set("to", job.hiring_manager_email);
    params.set("su", subject);
    params.set("body", letter(job));
    return "https://mail.google.com/mail/?" + params.toString();
  }

  function managerBlock(job) {
    if (!job.hiring_manager_name && !job.hiring_manager_title) return "";
    var name = job.hiring_manager_name || "Hiring manager";
    var title = job.hiring_manager_title || "";
    return '<div class="job-hm"><b>' + esc(name) + "</b>" +
      (title ? "<span>" + esc(title) + "</span>" : "") +
      "</div>";
  }

  function card(job) {
    var url = /^https:\/\//.test(job.source_url) ? job.source_url : "#";
    return '<article class="job-card" id="' + esc(job.id) + '">' +
      "<h2>" + esc(job.title) + "</h2>" +
      '<p class="job-co">' + esc(job.company) + "</p>" +
      '<p class="job-meta">' + esc(shortLocation(job)) + "</p>" +
      '<p class="job-meta">Posted ' + esc(job.posted_date) + ". Remove after " + esc(job.remove_after) + ".</p>" +
      '<p class="job-meta">Source: <a class="job-source" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(job.source) + "</a></p>" +
      managerBlock(job) +
      '<a class="btn btn-primary" href="' + esc(gmailLink(job)) + '" target="_blank" rel="noopener noreferrer">Reach out</a>' +
      "</article>";
  }

  function draw(jobs) {
    var now = today();
    var pick = place ? place.value : "";
    var open = jobs.filter(function (j) {
      if (j.remove_after && j.remove_after < now) return false;
      if (pick && j.place !== pick) return false;
      return true;
    });
    count.textContent = open.length + (open.length === 1 ? " job" : " jobs");
    grid.innerHTML = open.map(card).join("") || "<p>No jobs match.</p>";
  }

  fetch("data/recruiter-jobs.json")
    .then(function (r) { return r.json(); })
    .then(function (jobs) {
      draw(jobs);
      if (place) place.addEventListener("change", function () { draw(jobs); });
      if (location.hash) {
        var el = document.getElementById(location.hash.slice(1));
        if (el) el.scrollIntoView({ block: "center" });
      }
    })
    .catch(function () {
      count.textContent = "Jobs could not load.";
    });
})();
