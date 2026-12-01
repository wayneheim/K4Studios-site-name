import functionBudget from "../lib/function-budget.cjs";
import { existsSync } from "fs";
import path from "path";

async function handlerImplementation(event) {
  try {
    const { filename } = JSON.parse(event.body || "{}");
    if (!filename) return { statusCode: 400, body: "Filename required" };

    const filePath = path.join(process.cwd(), "src/data/Other/Show", filename);
    const exists = existsSync(filePath);

    return { statusCode: 200, body: JSON.stringify({ exists }) };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
}

export const handler = functionBudget.withFunctionBudget("checkShowExists", handlerImplementation);
