import { z } from "zod";
import { handle } from "@/lib/http";
import { setRole } from "@/lib/service";
import { apiActor } from "@/lib/session";
const Body = z.object({ targetId: z.string().max(40), role: z.enum(["reviewer", "supervisor", "admin", "auditor"]) });
export const POST = (req: Request) => handle(req, Body, async (b) => setRole(await apiActor(), b.targetId, b.role));
