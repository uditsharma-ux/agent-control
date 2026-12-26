import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authMode } from "./lib/env";

/** Gives each visitor of the public demo an id for their own copy of the data. */
function visitorCookie(request: NextRequest) {
  if (!process.env.SANDBOX_DATABASE_URL || /^[a-f0-9]{24}$/.test(request.cookies.get("ac_visitor")?.value ?? "")) return NextResponse.next();
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
  request.cookies.set("ac_visitor", id); // so this very request already sees it
  const response = NextResponse.next({ request });
  response.cookies.set("ac_visitor", id, { httpOnly: true, sameSite: "lax", secure: !!process.env.VERCEL, path: "/", maxAge: 30 * 86_400 });
  return response;
}

/** Keeps the sign-in session fresh and sends signed-out visitors to the sign-in page. Permissions are enforced elsewhere. */
export async function proxy(request: NextRequest) {
  if (authMode() !== "supabase") return visitorCookie(request);
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (all) => {
        for (const c of all) request.cookies.set(c.name, c.value);
        response = NextResponse.next({ request });
        for (const c of all) response.cookies.set(c.name, c.value, c.options);
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  if (!data.user && path !== "/login" && !path.startsWith("/api/")) return NextResponse.redirect(new URL("/login", request.url));
  return response;
}
export const config = { matcher: ["/((?!_next/static|_next/image|icon.svg).*)"] };
