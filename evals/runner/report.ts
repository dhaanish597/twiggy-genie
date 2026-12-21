import fs from "node:fs";
import path from "node:path";

const mdPath = path.resolve("evals/results/latest.md");
if (!fs.existsSync(mdPath)) {
  console.error("No evaluation results found yet. Run `pnpm eval:deterministic` or `pnpm eval:official` first.");
  process.exit(1);
}
console.log(fs.readFileSync(mdPath, "utf8"));
