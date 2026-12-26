import { Ban, Check, CircleAlert, Clock, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { STATUS, type Tone } from "@/lib/labels";
import type { Status } from "@/lib/domain/types";

const TONE: Record<Tone, string> = {
  ok: "bg-ok/12 text-ok", warn: "bg-warn/12 text-warn", bad: "bg-bad/14 text-bad", ai: "bg-ai/15 text-[#a9b1ff]", neutral: "bg-raised text-dim",
};
export const Chip = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-[13px] font-medium ${TONE[tone]}`}>{children}</span>
);
export const StatusChip = ({ status }: { status: Status }) => <Chip tone={STATUS[status].tone}>{STATUS[status].label}</Chip>;

const ICON = { ok: Check, warn: CircleAlert, bad: Ban, ai: Sparkles, neutral: Clock } as const;
const COLOR: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", ai: "text-ai", neutral: "text-dim" };
export const ToneIcon = ({ tone, className = "" }: { tone: Tone; className?: string }) => {
  const I = ICON[tone];
  return <I aria-hidden size={18} className={`shrink-0 ${COLOR[tone]} ${className}`} />;
};
export const BTN = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-3.5 text-[15px] font-medium transition-colors disabled:cursor-not-allowed";
export const PRIMARY = `${BTN} bg-ai-strong text-white hover:bg-[#6b70ee] disabled:bg-raised disabled:text-dim`;
export const SECONDARY = `${BTN} border border-line bg-surface hover:bg-raised disabled:text-dim`;
export const Heading = ({ children, id }: { children: ReactNode; id?: string }) => <h2 id={id} className="text-[17px] font-semibold">{children}</h2>;
