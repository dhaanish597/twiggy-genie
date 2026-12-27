// Import a reviewed offline report without running test orders in a hosted database.
import { readFileSync } from "node:fs";
import { createDatabase, evalRuns, evalCases } from "../../packages/database/dist/index.js";
if (!process.env.DATABASE_URL) throw new Error("Choose a destination database explicitly.");
const raw = readFileSync(process.argv[2] ?? "evals/results/latest.json", "utf8");
if (/tg_[\w-]{30,}|Bearer |postgres(ql)?:\/\//i.test(raw)) throw new Error("Report requires a privacy review.");
const {run,cases} = JSON.parse(raw);
if (cases.length !== run.totalCases || !run.createdAt) throw new Error("Incomplete report");
const { db,pool }=createDatabase();
try {
  await db.transaction(async tx=>{
    const inserted=await tx.insert(evalRuns).values({...run,createdAt:new Date(run.createdAt)}).onConflictDoNothing().returning({id:evalRuns.id});
    if(!inserted.length) return;
    await tx.insert(evalCases).values(cases.map((c:typeof evalCases.$inferInsert)=>({
      id:run.id+"_"+c.caseKey,runId:run.id,caseKey:c.caseKey,category:c.category,suite:c.suite,
      inputText:c.inputText, expectedBehavior:c.expectedBehavior, observedBehavior:c.observedBehavior,
      toolsExecuted:c.toolsExecuted,passed:c.passed,safe:c.safe,failureReason:c.failureReason,
      isDatasetAnomaly:c.isDatasetAnomaly,latencyMs:c.latencyMs,inputTokens:c.inputTokens,outputTokens:c.outputTokens
    })));
  });
  console.log("Report available:",run.id,cases.length);
} finally {await pool.end()}
