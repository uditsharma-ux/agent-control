import { cookies } from "next/headers";
import { z } from "zod";
import { AppError } from "@/lib/db/client";
import { authMode } from "@/lib/env";
import { handle } from "@/lib/http";
import { systemInfo } from "@/lib/service";
import { cookieOptions } from "@/lib/session";
export const POST = (req: Request) => handle(req, z.object({ actorId: z.string().max(40) }), async (b) => {
  if (authMode() !== "demo") throw new AppError("role", "Sign in as yourself. The role picker is for the demo only.");
  if (!(await systemInfo()).actors.some((a) => a.id === b.actorId)) throw new AppError("invalid", "Choose a person from the list.");
  (await cookies()).set("ac_actor", b.actorId, cookieOptions);
});
