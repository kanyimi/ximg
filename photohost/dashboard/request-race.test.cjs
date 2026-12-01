/* Run with node dashboard/request-race.test.cjs. No browser or packages needed. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
    path.join(__dirname, "../static/dashboard/dashboard.js"),
    "utf8",
);
const start = source.indexOf("  const dashboardBase =");
const end = source.indexOf("  function getCsrfToken()", start);
const requests = [];
const historyUpdates = [];
const content = {
    innerHTML: "",
    replaceChildren(element) { this.innerHTML = element.textContent; },
};
const context = {
    URL,
    Event,
    shell: { dataset: {
        baseUrl: "/ru/dashboard/",
        loadingMessage: "loading",
        errorMessage: "failed",
    } },
    content,
    navLinks: [],
    window: { location: { origin: "http://localhost" } },
    document: { createElement: () => ({ setAttribute() {} }), dispatchEvent() {} },
    history: { pushState(state, title, url) { historyUpdates.push(url); } },
    wireDynamicForms() {},
    fetch(url) {
        return new Promise((resolve, reject) => requests.push({ url, resolve, reject }));
    },
};
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);

async function run() {
    const first = context.loadRoute("stats", { start: "2026-11-01" });
    const second = context.loadRoute("stats", { start: "2026-11-29" });
    requests[1].resolve({ ok: true, text: async () => "new results" });
    await second;
    requests[0].resolve({ ok: true, text: async () => "old results" });
    await first;
    assert.equal(content.innerHTML, "new results");
    assert.equal(historyUpdates.length, 1);
    assert.ok(historyUpdates[0].includes("/ru/dashboard/stats/"));
    assert.ok(requests[1].url.includes("/ru/dashboard/partials/stats/"));

    const staleError = context.loadRoute("stats");
    const latest = context.loadRoute("stats");
    requests[3].resolve({ ok: true, text: async () => "latest results" });
    await latest;
    requests[2].reject(new Error("old network failure"));
    await staleError;
    assert.equal(content.innerHTML, "latest results");

    let resolveOldBody;
    const slowBody = context.loadRoute("stats");
    requests[4].resolve({ ok: true, text: () => new Promise(resolve => { resolveOldBody = resolve; }) });
    await Promise.resolve();
    const newerBody = context.loadRoute("stats");
    requests[5].resolve({ ok: true, text: async () => "newest results" });
    await newerBody;
    resolveOldBody("slow old body");
    await slowBody;
    assert.equal(content.innerHTML, "newest results");

    const failure = context.loadRoute("stats");
    requests[6].reject(new Error("network unavailable"));
    await failure;
    assert.equal(content.innerHTML, "failed");
    console.log("PASS: stale responses, stale errors, slow bodies, network errors, and localized URLs");
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
