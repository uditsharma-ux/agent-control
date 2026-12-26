"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function useSend() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send<T = unknown>(url: string, body: unknown, refresh = true, headers: Record<string, string> = {}): Promise<T | null> {
    setBusy(true); setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (refresh) router.refresh();
      if (!res.ok) { setError(data.error ?? "Something went wrong. Try again."); return null; }
      return data as T;
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      return null;
    } finally { setBusy(false); }
  }
  return { send, busy, error, setError, router };
}
