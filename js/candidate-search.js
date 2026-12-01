/* Preview candidates.
   One base URL. Point this at the shared full-database search later.
   Paths used today: /candidate-search and /search-filters. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof document !== "undefined") api.mount();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var CANDIDATE_API = "https://100xrecruiting.com/api/public";
  var LOGO = "img/brand/GetRecruiters-Group.jpg";
  var MAX_CARDS = 9;
  var MAX_RETRIES = 3;
  var BACKOFF_MS = [400, 900, 1800];
  var WARM_INTERVAL_MS = 3000;
  var WARM_LIMIT_MS = 60000;

  function cleanText(value, max) {
    var text = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
    if (!text) return "";
    return text.slice(0, max || 120);
  }

  function resultItems(data) {
    var list = null;
    if (Array.isArray(data)) list = data;
    else if (data && typeof data === "object") {
      if (Array.isArray(data.results)) list = data.results;
      else if (Array.isArray(data.candidates)) list = data.candidates;
      else if (Array.isArray(data.items)) list = data.items;
    }
    if (!list) return null;
    return list.filter(function (item) { return item && typeof item === "object"; });
  }

  /* 200 with a real list is the only empty case. Failures and 5xx stay busy and can retry. */
  function classify(status, data) {
    var retry = status === 0 || status >= 500;
    if (status !== 200) return { type: "busy", retry: retry };
    if (!data || data.ok === false) return { type: "busy", retry: false };
    var items = resultItems(data);
    if (!items) return { type: "busy", retry: false };
    if (!items.length) {
      if (data.warming === true) return { type: "warming", retry: false };
      return { type: "empty", retry: false };
    }
    return { type: "results", retry: false, items: items.slice(0, MAX_CARDS), total: data.total };
  }

  function backoffMs(retryNumber) {
    return BACKOFF_MS[retryNumber - 1] || BACKOFF_MS[BACKOFF_MS.length - 1];
  }

  function skillList(item) {
    var raw = item && item.skills;
    var parts = [];
    if (Array.isArray(raw)) parts = raw;
    else if (typeof raw === "string") parts = raw.split(",");
    return parts.map(function (part) { return cleanText(part, 40); }).filter(Boolean).slice(0, 6);
  }

  function whereText(item) {
    var city = cleanText(item && item.city, 80);
    var state = cleanText(item && item.state, 40);
    if (city && state) return city + ", " + state;
    return city || state;
  }

  function yearsText(item) {
    var years = item && item.years;
    if (typeof years === "string" && /^\d+$/.test(years.trim())) years = Number(years.trim());
    if (typeof years !== "number" || !isFinite(years) || years < 0) return "";
    var n = Math.round(years);
    return n === 1 ? "1 year" : n + " years";
  }

  function mount() {
    var form = document.getElementById("preview-filters");
    var statusEl = document.getElementById("preview-status");
    var gridEl = document.getElementById("preview-grid");
    if (!form || !statusEl || !gridEl) return;

    var titleInput = document.getElementById("pf-title");
    var zipInput = document.getElementById("pf-zip");
    var milesInput = document.getElementById("pf-miles");
    var yearsInput = document.getElementById("pf-years");
    var eduInput = document.getElementById("pf-edu");
    var skillsBox = document.getElementById("pf-skills");
    var active = null;
    var skillChoices = [];

    function paramsFromForm() {
      var params = new URLSearchParams();
      params.set("title", cleanText(titleInput && titleInput.value, 80));
      var zip = cleanText(zipInput && zipInput.value, 10);
      if (/^\d{5}$/.test(zip)) {
        params.set("zip", zip);
        params.set("miles", (milesInput && milesInput.value) || "25");
      }
      if (yearsInput && yearsInput.value) params.set("min_years", yearsInput.value);
      if (eduInput && eduInput.value) params.set("edu", eduInput.value);
      var picked = [];
      if (skillsBox) {
        skillsBox.querySelectorAll("input:checked").forEach(function (box) { picked.push(box.value); });
      }
      if (picked.length) params.set("skills", picked.join(","));
      return params;
    }

    function fillEducation(options) {
      if (!eduInput) return;
      var current = eduInput.value;
      eduInput.textContent = "";
      var any = document.createElement("option");
      any.value = "";
      any.textContent = "Any";
      eduInput.appendChild(any);
      (options || []).forEach(function (option) {
        if (!option || !option.value) return;
        var node = document.createElement("option");
        node.value = option.value;
        node.textContent = option.label || option.value;
        eduInput.appendChild(node);
      });
      eduInput.value = current;
    }

    function renderSkills() {
      if (!skillsBox) return;
      var checked = {};
      skillsBox.querySelectorAll("input:checked").forEach(function (box) { checked[box.value] = true; });
      skillsBox.textContent = "";
      if (!skillChoices.length) {
        var note = document.createElement("p");
        note.className = "preview-note";
        note.textContent = "Skills load after you enter a job title.";
        skillsBox.appendChild(note);
        return;
      }
      skillChoices.forEach(function (skill) {
        var label = document.createElement("label");
        label.className = "preview-skill";
        var box = document.createElement("input");
        box.type = "checkbox";
        box.value = skill;
        box.checked = !!checked[skill];
        label.appendChild(box);
        label.appendChild(document.createTextNode(" " + skill));
        skillsBox.appendChild(label);
      });
    }

    function showBusy() {
      gridEl.hidden = true;
      gridEl.textContent = "";
      statusEl.textContent = "";
      var text = document.createElement("p");
      text.textContent = "Search is busy, try again in a moment";
      var button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-primary";
      button.textContent = "Try again";
      button.addEventListener("click", function () { runSearch(); });
      statusEl.appendChild(text);
      statusEl.appendChild(button);
    }

    function showEmpty() {
      gridEl.hidden = true;
      gridEl.textContent = "";
      statusEl.textContent = "";
      var text = document.createElement("p");
      text.textContent = "No candidates match this search.";
      statusEl.appendChild(text);
    }

    function renderCard(item) {
      var card = document.createElement("article");
      card.className = "preview-card";
      var logo = document.createElement("img");
      logo.src = LOGO;
      logo.alt = "GetRecruiters";
      logo.width = 180;
      logo.height = 48;
      card.appendChild(logo);
      var heading = document.createElement("h3");
      heading.textContent = cleanText(item.title, 120) || "Candidate";
      card.appendChild(heading);
      var where = whereText(item);
      var years = yearsText(item);
      var degree = cleanText(item.degree, 80);
      var meta = [where, years, degree].filter(Boolean).join(" · ");
      if (meta) {
        var line = document.createElement("p");
        line.textContent = meta;
        card.appendChild(line);
      }
      var skills = skillList(item);
      if (skills.length) {
        var list = document.createElement("ul");
        skills.forEach(function (skill) {
          var li = document.createElement("li");
          li.textContent = skill;
          list.appendChild(li);
        });
        card.appendChild(list);
      }
      return card;
    }

    function showResults(kind) {
      statusEl.textContent = "";
      var count = document.createElement("p");
      var shown = kind.items.length;
      var total = typeof kind.total === "number" ? kind.total : shown;
      count.textContent = shown + " of " + total + " shown. Names stay off this page.";
      statusEl.appendChild(count);
      gridEl.hidden = false;
      gridEl.textContent = "";
      kind.items.forEach(function (item) { gridEl.appendChild(renderCard(item)); });
    }

    function requestOnce(url, signal) {
      return fetch(url, { headers: { Accept: "application/json" }, signal: signal }).then(function (res) {
        if (res.status !== 200) return { status: res.status, data: null };
        return res.json().then(function (data) {
          return { status: 200, data: data };
        }, function () {
          return { status: 0, data: null };
        });
      }, function () {
        return { status: 0, data: null };
      });
    }

    function wait(ms, signal) {
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(resolve, ms);
        if (!signal) return;
        if (signal.aborted) {
          clearTimeout(timer);
          reject(new Error("aborted"));
          return;
        }
        signal.addEventListener("abort", function () {
          clearTimeout(timer);
          reject(new Error("aborted"));
        }, { once: true });
      });
    }

    function fetchWithRetry(url, signal) {
      var retriesLeft = MAX_RETRIES;
      function once(retryNumber) {
        return requestOnce(url, signal).then(function (res) {
          var kind = classify(res.status, res.data);
          if (kind.type !== "busy" || !kind.retry || retriesLeft <= 0) return kind;
          retriesLeft -= 1;
          return wait(backoffMs(retryNumber), signal).then(function () {
            return once(retryNumber + 1);
          });
        });
      }
      return once(1);
    }

    function loadFilters() {
      var title = cleanText(titleInput && titleInput.value, 80);
      if (!title) {
        skillChoices = [];
        renderSkills();
        return;
      }
      var url = CANDIDATE_API + "/search-filters?title=" + encodeURIComponent(title);
      fetch(url, { headers: { Accept: "application/json" } }).then(function (res) {
        if (!res.ok) throw new Error("filters");
        return res.json();
      }).then(function (data) {
        skillChoices = Array.isArray(data.skills) ? data.skills.map(function (skill) {
          return cleanText(skill, 60);
        }).filter(Boolean) : [];
        fillEducation(Array.isArray(data.education) ? data.education : []);
        renderSkills();
      }).catch(function () {
        skillChoices = [];
        renderSkills();
      });
    }

    function runSearch() {
      var params = paramsFromForm();
      if (!params.get("title")) {
        statusEl.textContent = "Add a job title first.";
        return;
      }
      if (active) active.abort();
      active = typeof AbortController !== "undefined" ? new AbortController() : null;
      var signal = active ? active.signal : null;
      gridEl.hidden = true;
      gridEl.textContent = "";
      statusEl.textContent = "Looking for candidates.";
      var url = CANDIDATE_API + "/candidate-search?" + params.toString();
      var started = Date.now();
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, "", "preview.html?" + params.toString());
      }
      function attempt() {
        return fetchWithRetry(url, signal).then(function (kind) {
          if (signal && signal.aborted) return;
          if (kind.type === "results") {
            showResults(kind);
            return;
          }
          if (kind.type === "warming") {
            statusEl.textContent = "Loading candidates…";
            if (Date.now() - started >= WARM_LIMIT_MS) {
              showBusy();
              return;
            }
            return wait(WARM_INTERVAL_MS, signal).then(attempt);
          }
          if (kind.type === "empty") showEmpty();
          else showBusy();
        });
      }
      attempt().catch(function () {
        if (signal && signal.aborted) return;
        showBusy();
      });
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      runSearch();
    });
    if (titleInput) titleInput.addEventListener("change", loadFilters);

    var incoming = new URLSearchParams(window.location.search);
    if (titleInput && incoming.get("title")) titleInput.value = incoming.get("title");
    if (zipInput && incoming.get("zip")) zipInput.value = incoming.get("zip");
    if (milesInput && incoming.get("miles")) milesInput.value = incoming.get("miles");
    if (yearsInput && incoming.get("min_years")) yearsInput.value = incoming.get("min_years");
    loadFilters();
    if (incoming.get("title")) runSearch();
  }

  return {
    CANDIDATE_API: CANDIDATE_API,
    MAX_RETRIES: MAX_RETRIES,
    WARM_INTERVAL_MS: WARM_INTERVAL_MS,
    WARM_LIMIT_MS: WARM_LIMIT_MS,
    classify: classify,
    resultItems: resultItems,
    backoffMs: backoffMs,
    mount: mount
  };
});
