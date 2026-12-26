import { cookies } from "next/headers";
import { z } from "zod";
import { handle } from "@/lib/http";
import { resetDemo } from "@/lib/service";
import { apiActor, cookieOptions } from "@/lib/session";
export const POST = (req: Request) => handle(req, z.object({ on: z.boolean() }), async (b) => {
  const jar = await cookies();
  if (!b.on) { jar.delete("ac_guide"); return; }
  const actor = await apiActor();
  await resetDemo(actor);
  jar.set("ac_guide", "1", cookieOptions);
});
