import assert from "node:assert/strict";
import test from "node:test";
import {
    entryTime,
    formatParamValue,
    isExpiredError,
    isFailedResult,
    isUnavailableError,
    normalizeGovernancePending,
    permissionToolName,
    resultErrorMessage,
    shortSessionId,
    sortOldestFirst,
    timeAgo,
} from "./governance.js";

const NOW = Date.parse("2026-12-06T21:00:00.000Z");

test("timeAgo: just now, minutes, hours, days, old dates and bad input", () => {
    assert.equal(timeAgo("2026-12-06T20:59:30.000Z", NOW), "just now");
    assert.equal(timeAgo("2026-12-06T20:59:30.000Z", NOW, "pt"), "agora mesmo");
    assert.equal(timeAgo("2026-12-06T20:55:00.000Z", NOW), "5m ago");
    assert.equal(timeAgo("2026-12-06T20:55:00.000Z", NOW, "pt"), "há 5 min");
    assert.equal(timeAgo("2026-12-06T19:00:00.000Z", NOW), "2h ago");
    assert.equal(timeAgo("2026-12-06T19:00:00.000Z", NOW, "pt"), "há 2 h");
    assert.equal(timeAgo("2026-12-03T21:00:00.000Z", NOW), "3d ago");
    assert.equal(timeAgo("2026-12-03T21:00:00.000Z", NOW, "pt"), "há 3 d");
    assert.equal(timeAgo("2026-11-01T00:00:00.000Z", NOW), new Date("2026-11-01T00:00:00.000Z").toLocaleDateString("en-US"));
    assert.equal(timeAgo("not-a-date", NOW), "some time ago");
    assert.equal(timeAgo("not-a-date", NOW, "pt"), "há algum tempo");
    assert.equal(timeAgo(null, NOW), "some time ago");
});

test("shortSessionId: keeps short ids, truncates long ones", () => {
    assert.equal(shortSessionId("abc"), "abc");
    assert.equal(shortSessionId("vyfrkW74URVCdZhYxdih5X9CNspgl4ZjtvewgT3NPAc"), "vyfrkW74…");
    assert.equal(shortSessionId(""), "—");
    assert.equal(shortSessionId(null), "—");
});

test("formatParamValue: strings pass through, objects stringify, long values truncate", () => {
    assert.equal(formatParamValue("hello"), "hello");
    assert.equal(formatParamValue(null), "—");
    assert.equal(formatParamValue(42), "42");
    assert.equal(formatParamValue({ a: 1 }), '{"a":1}');
    assert.ok(formatParamValue("x".repeat(300)).endsWith("…"));
});

test("normalizeGovernancePending: keeps the card fields and the UI state", () => {
    const row = {
        id: "d1",
        sessionId: "s1",
        tool: "createTask",
        target: "board",
        reason: "Preset Read only: esta ação altera estado…",
        policySource: "preset:read_only",
        createdAt: "2026-12-06T20:00:00.000Z",
        command: { tool: "createTask", signature: "createTask(title=Teste)", params: [{ name: "title", value: "Teste" }] },
        question: "Confirmar: createTask (board)? …",
    };
    const pending = normalizeGovernancePending(row);
    assert.equal(pending.tool, "createTask");
    assert.equal(pending.target, "board");
    assert.equal(pending.signature, "createTask(title=Teste)");
    assert.deepEqual(pending.params, [{ name: "title", value: "Teste" }]);
    assert.equal(pending.createdMs, Date.parse("2026-12-06T20:00:00.000Z"));
    assert.equal(pending.expired, false);
    assert.equal(pending.busy, false);
    assert.equal(pending.confirmAlways, false);
});

test("normalizeGovernancePending: drops rows that cannot be resolved", () => {
    assert.equal(normalizeGovernancePending({}), null);
    assert.equal(normalizeGovernancePending({ id: "d1" }), null);
    assert.equal(normalizeGovernancePending({ sessionId: "s1" }), null);
    assert.equal(normalizeGovernancePending(null), null);
    const noCommand = normalizeGovernancePending({ id: "d1", sessionId: "s1", tool: "run_shell" });
    assert.equal(noCommand.signature, null);
    assert.deepEqual(noCommand.params, []);
});

test("sortOldestFirst: oldest first across both queue shapes, input untouched", () => {
    const newest = { createdMs: 3000 };
    const oldest = { receivedAt: 1000 };
    const middle = { at: 2000 };
    const sorted = sortOldestFirst([newest, middle, oldest]);
    assert.deepEqual(sorted, [oldest, middle, newest]);
    assert.deepEqual([newest, middle, oldest].map(entryTime), [3000, 2000, 1000]);
});

test("permissionToolName: extracts the tool from the Shell-built message", () => {
    assert.equal(permissionToolName("Bash aguarda sua decisão."), "Bash");
    assert.equal(permissionToolName("Read awaits your decision."), "Read");
    assert.equal(permissionToolName("Something else entirely"), null);
    assert.equal(permissionToolName(""), null);
});

test("isExpiredError / isUnavailableError: only the matching failure", () => {
    assert.equal(isExpiredError("Proposta expirada após reinício. Solicite uma nova proposta."), true);
    assert.equal(isExpiredError("Proposal expired after restart."), true);
    assert.equal(isExpiredError("Confirmação não encontrada nesta sessão"), false);
    assert.equal(isUnavailableError("Pedido indisponível nesta sessão."), true);
    assert.equal(isUnavailableError("Request no longer available."), true);
    assert.equal(isUnavailableError("Proposta expirada após reinício."), false);
});

test("isFailedResult / resultErrorMessage: all three api() failure shapes", () => {
    assert.equal(isFailedResult(null), true);
    assert.equal(isFailedResult(undefined), true);
    assert.equal(isFailedResult("ok"), true);
    assert.equal(isFailedResult({ error: "boom", status: 409, code: "request_rejected" }), true);
    assert.equal(isFailedResult({ success: false, error: "boom" }), true);
    assert.equal(isFailedResult({ ok: false, error: "boom" }), true);
    assert.equal(isFailedResult({ success: true, data: [] }), false);
    assert.equal(isFailedResult({ ok: true, request_id: "r1", decision: "allow" }), false);
    assert.equal(isFailedResult({ id: "d1", status: "approved" }), false);
    assert.equal(isFailedResult([]), false);
    assert.equal(resultErrorMessage({ error: "boom" }, "fallback"), "boom");
    assert.equal(resultErrorMessage({ error: "   " }, "fallback"), "fallback");
    assert.equal(resultErrorMessage(null, "fallback"), "fallback");
});
