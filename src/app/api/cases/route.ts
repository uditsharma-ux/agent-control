import { handle } from "@/lib/http";
import { createRequest, NewRequest } from "@/lib/service";
import { apiActor } from "@/lib/session";
export const maxDuration = 60;
export const POST = (req: Request) => handle(req, NewRequest, async (b) => createRequest(await apiActor(), b), "ai");
