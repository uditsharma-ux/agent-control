"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <div className="max-w-prose space-y-3"><h1 className="text-2xl font-semibold">This page could not load</h1>
    <p className="text-dim">No case was changed. If this is a new setup, check the database settings in your .env.local file.</p>
    <button onClick={reset} className="min-h-10 rounded-md border border-line px-4 hover:bg-raised">Try again</button></div>;
}
