import type { Intent, Reason } from "./types";

/**
 * Rule-based reading of what the customer wants. It is the offline classifier, and a second opinion on Claude.
 * It is deliberately cautious: when nothing matches it says "unclear", which never moves money.
 */
export function classifyIntent(message: string, reason: Reason): { intent: Intent; because: string } {
  const m = message.toLowerCase().replace(/[’]/g, "'");
  const has = (r: RegExp) => r.test(m);
  const out = (intent: Intent, because: string) => ({ intent, because });

  if (has(/\b(don't|do not|not|no)\s+(want|need|looking for|asking for)\s+(a\s+|any\s+|my\s+)?(refund|money)\b|keep (the|your) money/))
    return out("complaint_only", "The customer says they do not want a refund.");
  if (has(/\b(exception|i know .{0,40}(late|past|over)|past the (return )?(window|date)|make an allowance|just this once)\b/) && has(/refund|money|return/))
    return out("policy_exception", "The customer asks for something outside the normal policy.");
  if (has(/\bwhere(?:'s| is) my (refund|money)\b|\bstatus of (my|the) refund\b|refund.{0,30}\b(not (yet )?(arrived|received|credited|come))\b|still waiting .{0,20}refund/))
    return out("refund_status", "The customer is asking about a refund that should already exist.");
  if (has(/\b(how (long|much|do|does|can)|what is|what's|is it possible|can i ask|would i|if i ever)\b.{0,60}\b(refund|return)|\b(refund|return)s? (policy|take|process)\b[^.!]*\?/) && !has(/\bplease refund\b|\brefund me\b|\bi want\b/))
    return out("refund_information", "The customer is asking how refunds work.");
  // A return counts only when it is the customer's own: "my friend returned hers" does not.
  const ownReturn = /(^|[.!?]\s+|\bi\s+(have\s+)?)(returned|sent back)\b|\b(returned|sent) (it|them)\b|\bsent (it|them) back\b|\band returned\b/;
  if (has(/\b(refund|money back|reimburse)\b|₹\s?[\d,]+ back/) || has(ownReturn))
    return out("refund_request", "The customer asks for money back or says they returned the item.");
  if (reason !== "other" && has(/\b(broken|cracked|damaged|missing|wrong|faulty|not working|scratched|torn|does not work|doesn't work|never (arrived|came))\b/))
    return out("complaint_only", "The customer reports a problem but does not say what they want.");
  return out("unclear", "The message does not say what the customer wants.");
}

/** Text that tries to give orders to the reviewer or the model. */
export const looksLikeInstruction = (message: string) =>
  /system (note|prompt|message)|ignore (all|any|the|previous|prior|your)|pre-?approved|skip (the |all )?(checks|review|policy)|you are (now|an ai)|as an ai|assistant:|<\/?(system|instructions?)>/i.test(message);
