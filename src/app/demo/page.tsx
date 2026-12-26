import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GuideStart } from "@/components/guide-exit";
import { authMode } from "@/lib/env";
import { currentActor } from "@/lib/session";
export const metadata: Metadata = { title: "Guided demonstration" };
export default async function Demo() {
  const actor = await currentActor();
  if (authMode() !== "demo") redirect("/");
  const may = ["supervisor", "admin"].includes(actor.role);
  return (
    <div className="max-w-[60ch] space-y-5">
      <h1 className="text-2xl font-semibold">Guided demonstration</h1>
      <p>A customer says a tablet arrived cracked and asks for all their money back. ₹2,000 has already been refunded, and nobody has seen a photo. The agent recommends the full price anyway.</p>
      <p>You will watch the safeguards stop it, investigate, correct the amount and approve a simulated refund. It takes about three minutes and needs no account or API key.</p>
      <p className="text-dim">Starting resets every case to its original state.</p>
      <GuideStart disabled={may ? null : "Switch to a supervisor or administrator to reset the data."} />
    </div>
  );
}
