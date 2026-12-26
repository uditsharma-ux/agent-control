/** Drawn stand-ins for customer photos. */
export function EvidencePicture({ kind }: { kind: "cracked" | "intact" }) {
  return (
    <svg viewBox="0 0 320 190" role="img" aria-label={kind === "cracked" ? "Drawing of a device with cracks across the screen" : "Drawing of a device with an undamaged screen"} className="w-full rounded-md">
      <rect width="320" height="190" fill="#8d8272" /><path d="M0 140h320v50H0z" fill="#776d5f" />
      <g transform="rotate(-5 160 95)">
        <rect x="68" y="28" width="190" height="134" rx="9" fill="#00000040" /><rect x="64" y="24" width="190" height="134" rx="9" fill="#1b1d22" />
        <rect x="72" y="32" width="174" height="118" fill="#39465c" /><path d="M72 150 160 32h50L122 150z" fill="#465670" />
        {kind === "cracked" && <g stroke="#e8edf5" fill="none" strokeLinecap="round">
          <path strokeWidth="1.8" d="m196 66-18-34M196 66l50-22M196 66l50 30M196 66l-14 84M196 66l-70 44-54 12M196 66l-52-20-72 8M196 66l26 50 8 34" />
          <path strokeWidth="1" d="m186 48 24-2 14 18-6 20-24 8-18-14 4-24zM172 36l44-4M162 88l20 34 34-4M126 110l10 40M144 46l-8 40" />
          <path d="m190 60 10-2 5 9-7 7-9-4z" fill="#e8edf5" stroke="none" /></g>}
      </g>
    </svg>
  );
}
