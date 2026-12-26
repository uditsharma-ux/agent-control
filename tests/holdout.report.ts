import { writeFileSync } from "node:fs";
import { test } from "vitest";
import { HOLDOUT } from "@/lib/lab/holdout";
import { evaluate } from "@/lib/lab/run";

test("write the held-out results", async () => {
  const rows = [];
  for (const s of HOLDOUT) rows.push({ id: s.id, ...(await evaluate(s.id, "simulated")).result });
  writeFileSync(process.env.OUT ?? "/tmp/holdout.json", JSON.stringify(rows, null, 1));
}, 120_000);
