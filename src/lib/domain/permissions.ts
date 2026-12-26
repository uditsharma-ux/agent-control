import { inr } from "../format";
import type { Actor } from "./types";

export type Permission = { ok: true } | { ok: false; why: string };
const no = (why: string): Permission => ({ ok: false, why });
type A = Pick<Actor, "role" | "approval_limit">;

export function canAct(a: Pick<Actor, "role">): Permission {
  if (a.role === "reviewer" || a.role === "supervisor") return { ok: true };
  if (a.role === "auditor") return no("Auditors can read everything but cannot change a case.");
  if (a.role === "admin") return no("Administrators manage policy and people. They do not decide refunds.");
  return no("Only a reviewer or supervisor can do this.");
}
export function canApprove(a: A, amount: number, needsSupervisor = false): Permission {
  if (a.role === "agent") return no("The AI can propose a refund but never approve one.");
  const base = canAct(a);
  if (!base.ok) return base;
  if (needsSupervisor && a.role !== "supervisor") return no("This refund needs a supervisor.");
  if (amount > a.approval_limit) return no(`Your approval limit is ${inr(a.approval_limit)}. A supervisor needs to approve this one.`);
  return { ok: true };
}
export const canManage = (a: Pick<Actor, "role">): Permission =>
  a.role === "admin" ? { ok: true } : no("Only an administrator can change policy or permissions.");
