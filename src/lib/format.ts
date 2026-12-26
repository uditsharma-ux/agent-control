const fmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** Paise to "₹8,499". */
export const inr = (paise: number) => fmt.format(paise / 100);
const d = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const dt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
export const date = (s: string) => d.format(new Date(s));
export const dateTime = (s: string) => dt.format(new Date(s));
export function ago(s: string, now = Date.now()) {
  const m = Math.max(0, Math.round((now - Date.parse(s)) / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} hr` : `${Math.round(h / 24)} days`;
}
