import Link from "next/link";
export default function NotFound() {
  return <div className="space-y-3"><h1 className="text-2xl font-semibold">That case does not exist</h1>
    <p className="text-dim">It may have been removed when the demo was reset.</p><Link href="/" className="text-ai underline">Open the review queue</Link></div>;
}
