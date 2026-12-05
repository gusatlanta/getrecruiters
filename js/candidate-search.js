/* Preview candidates.
   One base URL. The search is 100X's public candidate search with field=recruiting, the same
   recruiter pool search-recruiters.html uses. It matches a job title and a city or state; it has
   no ZIP radius. Years, education and skills are filtered here, on the first 100 results. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof document !== "undefined") api.mount();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var CANDIDATE_API = "https://100xrecruiting.com/api/public";
  var SEARCH_PATH = "/candidates/search";
  var FIELD = "recruiting";
  var PER_PAGE = 100;
  var LOGO = "img/brand/GetRecruiters-Group.jpg";
  var MAX_CARDS = 9;
  var MAX_SKILLS = 12;
  var MAX_RETRIES = 3;
  var BACKOFF_MS = [400, 900, 1800];
  var WARM_INTERVAL_MS = 3000;
  var WARM_LIMIT_MS = 60000;
  /* Education is a minimum: Bachelors also keeps Masters and Doctorate. */
  var EDUCATION = ["Associates", "Bachelors", "Masters", "Doctorate"];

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
    return { type: "results", retry: false, items: items, total: data.total, floor: data.total_is_floor === true };
  }

  function backoffMs(retryNumber) {
    return BACKOFF_MS[retryNumber - 1] || BACKOFF_MS[BACKOFF_MS.length - 1];
  }

  function searchUrl(title, location) {
    var params = new URLSearchParams();
    params.set("field", FIELD);
    params.set("per", String(PER_PAGE));
    params.set("title", cleanText(title, 80));
    var place = cleanText(location, 60);
    if (place) params.set("location", place);
    return CANDIDATE_API + SEARCH_PATH + "?" + params.toString();
  }

  function labels(raw, max) {
    var parts = [];
    if (Array.isArray(raw)) parts = raw;
    else if (typeof raw === "string") parts = raw.split(",");
    return parts.map(function (part) {
      if (part && typeof part === "object") part = part.name;
      return cleanText(part, max || 40);
    }).filter(Boolean);
  }

  function skillList(item) {
    return labels(item && item.skills).slice(0, 6);
  }

  function skillKeys(item) {
    var keys = {};
    labels(item && item.skills, 60).concat(labels(item && item.systems, 60)).forEach(function (label) {
      keys[label.toLowerCase()] = true;
    });
    return keys;
  }

  /* The most common skills and systems in the results, for the Skills checkboxes. */
  function topSkills(items, max) {
    var counts = {};
    var names = {};
    (items || []).forEach(function (item) {
      var seen = {};
      labels(item && item.skills, 60).concat(labels(item && item.systems, 60)).forEach(function (label) {
        var key = label.toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        counts[key] = (counts[key] || 0) + 1;
        if (!names[key]) names[key] = label;
      });
    });
    return Object.keys(counts).sort(function (a, b) {
      return counts[b] - counts[a] || names[a].localeCompare(names[b]);
    }).slice(0, max || MAX_SKILLS).map(function (key) { return names[key]; });
  }

  function eduLevel(item) {
    var text = cleanText(item && (item.education_level || item.degree), 80).toLowerCase();
    if (!text) return "";
    if (/doctor|ph\.?d/.test(text)) return "Doctorate";
    if (/master|mba/.test(text)) return "Masters";
    if (/bachelor/.test(text)) return "Bachelors";
    if (/associate/.test(text)) return "Associates";
    if (/certif/.test(text)) return "Certification";
    return "";
  }

  function yearsNumber(item) {
    var years = item && item.years;
    if (typeof years === "string" && /^\d+(\.\d+)?$/.test(years.trim())) years = Number(years.trim());
    if (typeof years !== "number" || !isFinite(years) || years < 0) return null;
    return years;
  }

  /* filters: { minYears: number|null, edu: "Bachelors"|"" , skills: [labels] } */
  function filterRows(items, filters) {
    var f = filters || {};
    var minYears = typeof f.minYears === "number" && f.minYears > 0 ? f.minYears : null;
    var eduRank = f.edu ? EDUCATION.indexOf(f.edu) : -1;
    var wanted = (f.skills || []).map(function (s) { return String(s).toLowerCase(); });
    return (items || []).filter(function (item) {
      if (minYears !== null) {
        var years = yearsNumber(item);
        if (years === null || years < minYears) return false;
      }
      if (eduRank >= 0 && EDUCATION.indexOf(eduLevel(item)) < eduRank) return false;
      if (wanted.length) {
        var have = skillKeys(item);
        if (!wanted.some(function (key) { return have[key]; })) return false;
      }
      return true;
    });
  }

  function whereText(item) {
    var place = cleanText(item && item.location, 80);
    if (place) return place;
    var city = cleanText(item && item.city, 80);
    var state = cleanText(item && item.state, 40);
    if (city && state) return city + ", " + state;
    return city || state;
  }

  function yearsText(item) {
    var years = yearsNumber(item);
    if (years === null) return "";
    var n = Math.round(years);
    return n === 1 ? "1 year" : n + " years";
  }

  function countText(n) {
    return Number(n).toLocaleString("en-US");
  }

  function mount() {
    var form = document.getElementById("preview-filters");
    var statusEl = document.getElementById("preview-status");
    var gridEl = document.getElementById("preview-grid");
    if (!form || !statusEl || !gridEl) return;

    var titleInput = document.getElementById("pf-title");
    var locationInput = document.getElementById("pf-location");
    var yearsInput = document.getElementById("pf-years");
    var eduInput = document.getElementById("pf-edu");
    var skillsBox = document.getElementById("pf-skills");
    var active = null;
    var skillChoices = [];

    function checkedSkills() {
      var picked = [];
      if (skillsBox) {
        skillsBox.querySelectorAll("input:checked").forEach(function (box) { picked.push(box.value); });
      }
      return picked;
    }

    function currentFilters() {
      var years = yearsInput && yearsInput.value ? Number(yearsInput.value) : null;
      return {
        minYears: typeof years === "number" && isFinite(years) ? years : null,
        edu: (eduInput && eduInput.value) || "",
        skills: checkedSkills()
      };
    }

    function fillEducation() {
      if (!eduInput) return;
      var current = eduInput.value;
      eduInput.textContent = "";
      var any = document.createElement("option");
      any.value = "";
      any.textContent = "Any";
      eduInput.appendChild(any);
      EDUCATION.forEach(function (level) {
        var node = document.createElement("option");
        node.value = level;
        node.textContent = level === "Doctorate" ? level : level + " or higher";
        eduInput.appendChild(node);
      });
      eduInput.value = current;
    }

    function renderSkills() {
      if (!skillsBox) return;
      var checked = {};
      checkedSkills().forEach(function (skill) { checked[skill] = true; });
      skillsBox.textContent = "";
      if (!skillChoices.length) {
        var note = document.createElement("p");
        note.className = "preview-note";
        note.textContent = "Skills show after you search.";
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

    function showEmpty(message) {
      gridEl.hidden = true;
      gridEl.textContent = "";
      statusEl.textContent = "";
      var text = document.createElement("p");
      text.textContent = message || "No candidates match this search.";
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
      var meta = [whereText(item), yearsText(item), eduLevel(item)].filter(Boolean).join(" · ");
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
      skillChoices = topSkills(kind.items, MAX_SKILLS);
      renderSkills();
      var filters = currentFilters();
      var filtering = filters.minYears !== null || !!filters.edu || filters.skills.length > 0;
      var rows = filtering ? filterRows(kind.items, filters) : kind.items;
      if (!rows.length) {
        showEmpty("No candidates match these filters.");
        return;
      }
      var shown = rows.slice(0, MAX_CARDS);
      var total = typeof kind.total === "number" ? kind.total : kind.items.length;
      var loadedAll = kind.items.length >= total;
      var line;
      if (!filtering) line = shown.length + " of " + countText(total) + (kind.floor ? "+" : "") + " shown.";
      else if (loadedAll) line = shown.length + " of " + countText(rows.length) + " shown.";
      else line = shown.length + " shown from the top " + kind.items.length + " results.";
      statusEl.textContent = "";
      var count = document.createElement("p");
      count.textContent = line + " Names stay off this page.";
      statusEl.appendChild(count);
      gridEl.hidden = false;
      gridEl.textContent = "";
      shown.forEach(function (item) { gridEl.appendChild(renderCard(item)); });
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

    function runSearch() {
      var title = cleanText(titleInput && titleInput.value, 80);
      if (!title) {
        statusEl.textContent = "Add a job title first.";
        return;
      }
      var place = cleanText(locationInput && locationInput.value, 60);
      if (active) active.abort();
      active = typeof AbortController !== "undefined" ? new AbortController() : null;
      var signal = active ? active.signal : null;
      gridEl.hidden = true;
      gridEl.textContent = "";
      statusEl.textContent = "Looking for candidates.";
      var url = searchUrl(title, place);
      var started = Date.now();
      if (window.history && window.history.replaceState) {
        var shown = new URLSearchParams();
        shown.set("title", title);
        if (place) shown.set("location", place);
        window.history.replaceState(null, "", "preview.html?" + shown.toString());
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

    fillEducation();
    renderSkills();
    var incoming = new URLSearchParams(window.location.search);
    if (titleInput && incoming.get("title")) titleInput.value = incoming.get("title");
    if (locationInput && incoming.get("location")) locationInput.value = incoming.get("location");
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
    searchUrl: searchUrl,
    topSkills: topSkills,
    filterRows: filterRows,
    eduLevel: eduLevel,
    mount: mount
  };
});
