import type { Status, Verdict } from "./types";

export const TRANSITIONS: Record<Status, Status[]> = {
  received: ["ready", "needs_review", "blocked", "rejected", "awaiting_evidence", "awaiting_clarification"],
  ready: ["needs_review", "blocked", "awaiting_evidence", "awaiting_clarification", "rejected", "approved"],
  needs_review: ["ready", "blocked", "awaiting_evidence", "awaiting_clarification", "rejected", "approved"],
  blocked: ["ready", "needs_review", "awaiting_evidence", "awaiting_clarification", "rejected"],
  awaiting_evidence: ["ready", "needs_review", "blocked", "awaiting_clarification", "rejected"],
  awaiting_clarification: ["ready", "needs_review", "blocked", "awaiting_evidence", "rejected"],
  approved: ["executed"],
  executed: [],
  rejected: [],
};
export const isClosed = (s: Status) => s === "executed" || s === "rejected";
export const isWaiting = (s: Status) => s === "awaiting_evidence" || s === "awaiting_clarification";
export const canApproveFrom = (s: Status) => TRANSITIONS[s].includes("approved");
export const statusForVerdict = (v: Verdict): Status => (v === "clear" ? "ready" : v === "review" ? "needs_review" : "blocked");
