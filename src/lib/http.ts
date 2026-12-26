import "server-only";
import { z } from "zod";
import { AppError, rpc } from "./db/client";

const STATUS: Record<string, number> = { auth: 401, role: 403, limit: 403, not_found: 404, conflict: 409, state: 409, policy: 409, balance: 409, rate: 429 };
/** Requests per window, per caller. */
export const LIMITS = { write: [60, 60], ai: [15, 60], login: [10, 300], lab: [200, 600] } as const;

const caller = (req: Request) => req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";

export async function handle<T>(req: Request, schema: z.ZodType<T>, run: (body: T) => Promise<unknown>, limit: keyof typeof LIMITS = "write") {
  try {
    // Browsers cannot send this content type across sites without permission.
    if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Send JSON." }, { status: 415 });
    const origin = req.headers.get("origin");
    if (origin && new URL(origin).host !== req.headers.get("host")) return Response.json({ error: "Request from another site refused." }, { status: 403 });
    const text = await req.text();
    if (text.length > 20_000) return Response.json({ error: "That request is too large." }, { status: 413 });
    const [max, seconds] = LIMITS[limit];
    const scale = Number(process.env.RATE_LIMIT_SCALE || 1); // automated tests raise this
    if (!(await rpc<boolean>("ac_rate_limit", { bucket: `${limit}:${caller(req)}`, limit: max * scale, seconds }))) throw new AppError("rate", "Too many requests. Wait a minute and try again.");
    let json: unknown = null;
    try { json = JSON.parse(text); } catch {}
    const parsed = schema.safeParse(json);
    if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Check the form." }, { status: 400 });
    return Response.json((await run(parsed.data)) ?? { ok: true });
  } catch (e) {
    if (e instanceof AppError) return Response.json({ error: e.message, code: e.code }, { status: STATUS[e.code] ?? 400 });
    console.error(e);
    return Response.json({ error: "Something failed on the server. Nothing was changed. Try again." }, { status: 500 });
  }
}
