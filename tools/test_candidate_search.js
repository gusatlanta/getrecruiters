/* Classifies search responses. A failed fetch or a 5xx is never an empty result. */
var api = require("../js/candidate-search.js");

function assert(cond, message) {
  if (!cond) {
    console.error(message);
    process.exit(1);
  }
}

var empty = api.classify(200, { ok: true, results: [], total: 0 });
assert(empty.type === "empty", "200 with zero results is empty");

var warming = api.classify(200, { ok: true, warming: true, results: [], total: 0 });
assert(warming.type === "warming", "warming with an empty list keeps loading");
assert(warming.type !== "empty", "warming is not a no-results message");

var warmingRows = api.classify(200, { ok: true, warming: true, results: [{ title: "Recruiter" }], total: 1 });
assert(warmingRows.type === "results", "warming with rows still shows candidates");

assert(api.WARM_INTERVAL_MS === 3000, "warming retries about every 3 seconds");
assert(api.WARM_LIMIT_MS === 60000, "warming retries for about 60 seconds");

var hit = api.classify(200, { ok: true, results: [{ title: "Recruiter" }], total: 1 });
assert(hit.type === "results" && hit.items.length === 1, "200 with rows is results");

[0, 500, 502, 503].forEach(function (status) {
  var kind = api.classify(status, null);
  assert(kind.type === "busy" && kind.retry, "status " + status + " retries");
  assert(kind.type !== "empty", "status " + status + " is not empty");
});

var client = api.classify(400, { ok: false });
assert(client.type === "busy" && !client.retry, "4xx is busy and does not retry");

var bad = api.classify(200, { ok: false });
assert(bad.type === "busy", "200 ok:false is not an empty result");

var missing = api.classify(200, { ok: true });
assert(missing.type === "busy", "200 without a list is not an empty result");

assert(api.MAX_RETRIES >= 2 && api.MAX_RETRIES <= 3, "retry 2 to 3 times");
assert(api.backoffMs(2) > api.backoffMs(1), "backoff grows");
assert(api.CANDIDATE_API.indexOf("http") === 0, "one public API base");

/* The search asks the recruiter pool (field=recruiting) by title and city or state. */
var url = new URL(api.searchUrl(" Technical  Recruiter ", "Atlanta, GA"));
assert(url.pathname === "/api/public/candidates/search", "searches the public candidate search");
assert(url.searchParams.get("field") === "recruiting", "searches the recruiter pool");
assert(url.searchParams.get("title") === "Technical Recruiter", "sends the cleaned title");
assert(url.searchParams.get("location") === "Atlanta, GA", "sends the city or state");
assert(!new URL(api.searchUrl("Recruiter", "")).searchParams.has("location"), "no location when blank");

var rows = [
  { title: "Recruiter", years: 7, education_level: "Bachelors", skills: ["Sourcing", "Full Cycle"], systems: ["Bullhorn"] },
  { title: "Sourcer", years: "2", education_level: "Masters", skills: ["Sourcing"] },
  { title: "Coordinator", years: "", skills: ["Scheduling"] }
];
assert(api.topSkills(rows, 2)[0] === "Sourcing", "most common skill comes first");
assert(api.filterRows(rows, { minYears: 5 }).length === 1, "years is a minimum and skips unknown years");
assert(api.filterRows(rows, { edu: "Bachelors" }).length === 2, "education is a minimum");
assert(api.filterRows(rows, { skills: ["bullhorn"] }).length === 1, "skills match skills or systems");
assert(api.filterRows(rows, {}).length === 3, "no filters keeps every row");
assert(api.classify(200, { ok: true, results: rows, total: 3 }).items.length === 3, "results keep every row for filtering");

console.log("candidate search checks passed");
