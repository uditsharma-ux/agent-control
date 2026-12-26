"use client";
import { useSend } from "./use-send";
export function GuideExit() {
  const { send, busy } = useSend();
  return <button className="text-[14px] text-dim underline underline-offset-4 hover:text-ink" disabled={busy} onClick={() => send("/api/guide", { on: false })}>End the guide</button>;
}
export function GuideStart({ disabled }: { disabled: string | null }) {
  const { send, busy, error, router } = useSend();
  return (
    <div className="space-y-2">
      <button className="inline-flex min-h-10 items-center rounded-md bg-ai-strong px-4 font-medium text-white hover:bg-[#6b70ee] disabled:bg-raised disabled:text-dim" disabled={busy || !!disabled}
        onClick={async () => { if (await send("/api/guide", { on: true }, false)) { router.push("/cases/RF-2048"); router.refresh(); } }}>
        {busy ? "Preparing…" : "Reset the data and start"}</button>
      {(disabled || error) && <p role="alert" className="text-bad">{disabled ?? error}</p>}
    </div>
  );
}
