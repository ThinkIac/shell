/**
 * governance.js — Pure helpers for the governance approvals panel in
 * `NtfyInbox.svelte`.
 *
 * The panel has two real sources of pending decisions, and neither is
 * invented here:
 *
 * - Cognitive-governance confirmations, listed with
 *   `GET /cognitive-governance/confirmations/pending` and resolved with
 *   `POST /cognitive-governance/confirmations/resolve`
 *   (`{ sessionId, decisionId, approved }`). "Approve always" is that
 *   one-time approval plus `POST /cognitive-governance/policy`
 *   (`{ sessionId, mode: "auto" }`): the session stops asking for
 *   confirmation afterwards (blocked actions stay blocked).
 * - Claude CLI permission requests, pushed into the inbox with
 *   `kind === "governance"` and resolved with
 *   `POST /permission/resolve`
 *   (`{ request_id, session_id, decision: "allow" | "deny" }`).
 *   There is no always-approve for these: the backend only accepts one
 *   allow/deny decision per request.
 *
 * Nothing in this file touches the network or the DOM, so it is covered by
 * `governance.test.js` with plain `node --test`.
 */

/** Locales for the relative-time labels. */
const TIME_LABELS = {
    en: { now: "just now", minute: "m ago", hour: "h ago", day: "d ago", unknown: "some time ago" },
    pt: { now: "agora mesmo", minute: " min", hour: " h", day: " d", unknown: "há algum tempo" },
};

/**
 * Relative time for a decision's `createdAt` ("há quanto tempo espera").
 * Returns a short label; falls back to a calendar date after a week and to
 * "some time ago" / "há algum tempo" when the timestamp is unusable.
 */
export function timeAgo(iso, nowMs = Date.now(), locale = "en") {
    const labels = TIME_LABELS[locale] || TIME_LABELS.en;
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return labels.unknown;
    const diff = Math.max(0, nowMs - ts);
    const minute = 60_000;
    const hour = 3_600_000;
    const day = 86_400_000;
    if (diff < minute) return labels.now;
    if (diff < hour) {
        const n = Math.floor(diff / minute);
        return locale === "pt" ? `há ${n}${labels.minute}` : `${n}${labels.minute}`;
    }
    if (diff < day) {
        const n = Math.floor(diff / hour);
        return locale === "pt" ? `há ${n}${labels.hour}` : `${n}${labels.hour}`;
    }
    if (diff < 7 * day) {
        const n = Math.floor(diff / day);
        return locale === "pt" ? `há ${n}${labels.day}` : `${n}${labels.day}`;
    }
    return new Date(ts).toLocaleDateString(locale === "pt" ? "pt-BR" : "en-US");
}

/** Short, still recognisable form of an opaque session id. */
export function shortSessionId(sessionId) {
    const id = String(sessionId || "");
    if (!id) return "—";
    return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

/** A parameter value as displayable text (values arrive redacted). */
export function formatParamValue(value) {
    if (typeof value === "string") return value.length > 200 ? `${value.slice(0, 200)}…` : value;
    if (value === null || value === undefined) return "—";
    try {
        const text = JSON.stringify(value);
        return text.length > 200 ? `${text.slice(0, 200)}…` : text;
    } catch {
        return String(value);
    }
}

/**
 * Normalises one row of `listPending` into the card model. Returns `null`
 * for rows without the identifiers a resolution needs.
 */
export function normalizeGovernancePending(row = {}) {
    if (!row?.id || !row?.sessionId) return null;
    const command = row.command && typeof row.command === "object" ? row.command : null;
    const params = Array.isArray(command?.params)
        ? command.params.filter((param) => param && typeof param.name === "string")
        : [];
    return {
        id: String(row.id),
        sessionId: String(row.sessionId),
        tool: String(row.tool || "action"),
        target: row.target ?? null,
        reason: String(row.reason || ""),
        policySource: row.policySource || null,
        createdAt: row.createdAt || null,
        createdMs: Date.parse(row.createdAt) || 0,
        question: String(row.question || ""),
        signature: command?.signature || null,
        params,
        confirmLabel: row.confirmLabel || "Approve action",
        cancelLabel: row.cancelLabel || "Deny action",
        // UI state, preserved across refreshes by the component.
        expired: false,
        error: null,
        busy: false,
        confirmAlways: false,
    };
}

/** Timestamp used to order a queue entry, oldest first. */
export function entryTime(entry = {}) {
    return entry.at ?? entry.createdMs ?? entry.receivedAt ?? 0;
}

/** Oldest first, without mutating the input. */
export function sortOldestFirst(list = []) {
    return [...list].sort((a, b) => entryTime(a) - entryTime(b));
}

/**
 * Tool name of a Claude CLI permission request, from the inbox message the
 * Shell itself builds (`"<tool> awaits your decision."` / `"<tool> aguarda
 * sua decisão."`). Returns `null` when the message does not follow that
 * shape, so the card falls back to a generic title instead of guessing.
 */
export function permissionToolName(message = "") {
    const text = String(message || "").trim();
    for (const suffix of [" awaits your decision.", " aguarda sua decisão."]) {
        if (text.endsWith(suffix)) return text.slice(0, -suffix.length).trim() || null;
    }
    return null;
}

/**
 * Whether a failed approval means the proposal expired after a server
 * restart. Approving then is refused by the backend ("Proposta expirada
 * após reinício…"); denying still works, so an expired card keeps its
 * Deny button and is never hidden.
 */
export function isExpiredError(message = "") {
    return /expirad|rein[ií]cio|expired|restart/i.test(String(message || ""));
}

/**
 * Whether a failed permission resolve means the request is gone for good
 * (timeout or already answered): the in-memory request no longer exists,
 * so the card can be removed locally.
 */
export function isUnavailableError(message = "") {
    return /indispon[ií]vel|unavailable|no longer available|not available/i.test(String(message || ""));
}

/**
 * The `api()` helper returns either the unwrapped payload, an HTTP error
 * envelope (`{ error, status, code }`) or a tool envelope
 * (`{ success: false, error }` / `{ ok: false, error }`). All three failure
 * shapes count as failed.
 */
export function isFailedResult(result) {
    if (!result || typeof result !== "object") return true;
    if (result.error) return true;
    if (result.success === false) return true;
    if (result.ok === false) return true;
    return false;
}

export function resultErrorMessage(result, fallback) {
    if (result && typeof result === "object" && typeof result.error === "string" && result.error.trim()) {
        return result.error;
    }
    return fallback;
}
