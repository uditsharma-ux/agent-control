import { z } from "zod";
import { handle } from "@/lib/http";
import { resetDemo } from "@/lib/service";
import { apiActor } from "@/lib/session";
export const POST = (req: Request) => handle(req, z.object({}), async () => resetDemo(await apiActor()));
