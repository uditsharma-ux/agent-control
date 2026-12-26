import { z } from "zod";
import { handle } from "@/lib/http";
import { act, ActionInput } from "@/lib/service";
import { apiActor } from "@/lib/session";
export const maxDuration = 60;
const Body = z.object({ version: z.number().int(), action: ActionInput, key: z.string().min(8).max(80).optional() });
export const POST = async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const ai = req.headers.get("x-ai-call") === "1";
  return handle(req, Body, async (b) => act(await apiActor(), id, b.version, b.action, b.key), ai ? "ai" : "write");
};
