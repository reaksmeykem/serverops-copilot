import { streamDiagnosis } from "./stepfun.mjs";
import { parseReport } from "./report.mjs";

/**
 * Runs one diagnosis, retrying once with low reasoning effort (and a larger
 * output budget) if the first attempt produced no usable JSON report — for
 * example when Step 5 spends all max_tokens on reasoning and stops with
 * finish_reason "length".
 */
export async function runDiagnosis(params, config, onEvent) {
  const attempts = [{ ...config }];
  if ((config.reasoningEffort || "medium") !== "low") {
    attempts.push({ ...config, reasoningEffort: "low", maxTokens: Math.max(config.maxTokens || 0, 24000) });
  }
  let last = null;
  for (let i = 0; i < attempts.length; i++) {
    if (i > 0) onEvent?.({ type: "reset", attempt: i + 1 });
    const gen = streamDiagnosis(params, attempts[i]);
    let step = await gen.next();
    while (!step.done) {
      if (step.value) onEvent?.(step.value);
      step = await gen.next();
    }
    const result = step.value;
    const report = parseReport(result.content, params.input);
    last = { result, report, attempt: i + 1 };
    if (report) return last;
  }
  return last;
}
