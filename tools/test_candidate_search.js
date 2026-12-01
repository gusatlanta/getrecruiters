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

console.log("candidate search checks passed");
