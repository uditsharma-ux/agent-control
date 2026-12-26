import { z } from "zod";
import { handle } from "@/lib/http";
import { previewDraft, publishDraft, RulesInput, saveDraft } from "@/lib/service";
import { apiActor } from "@/lib/session";
export const maxDuration = 60;
const Body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("save"), rules: RulesInput, note: z.string().trim().min(3, "Say what changed and why.").max(300) }),
  z.object({ op: z.literal("preview") }),
  z.object({ op: z.literal("publish"), version: z.string().max(40) }),
]);
export const POST = (req: Request) => handle(req, Body, async (b) => {
  const actor = await apiActor();
  return b.op === "save" ? saveDraft(actor, b.rules, b.note) : b.op === "preview" ? previewDraft(actor) : publishDraft(actor, b.version);
});
