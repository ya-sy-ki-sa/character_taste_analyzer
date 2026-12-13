import type { GenerationBrief } from "../../../shared/contracts/generation-brief";
import { first } from "../../lib/db";
import { GENERATION_PROMPT_VERSION } from "../../llm/prompts/generation";
import type { Env, GenerationWorkflowParams } from "../../types";
import * as repository from "./repositories/checkpoints";
import { candidateSchemasForBrief, validationSchemaForBrief } from "./schemas";
import { reconcileGenerationValidation } from "./validation";

/** Reuse only complete, validated candidates from the same brief and prompt version. */
export async function loadCandidateCheckpoint(env: Env, params: GenerationWorkflowParams, brief: GenerationBrief) {
  const row = await first<{
    id: string;
    character_json: string;
    validation_json: string;
    model_run_metadata_id: string;
    prompt_version: string;
  }>(
    repository.selectCandidate(env.DB, [
      params.generationRequestId,
      params.ownerUserId,
      params.analysisDomain,
      brief.briefId,
    ]),
  );
  const ids = brief.preferenceSelections.map((item) => item.profileSnapshotItemId);
  const schemas = candidateSchemasForBrief(brief.briefId, ids);
  const schema = params.analysisDomain === "dark" ? schemas.dark : schemas.standard;
  if (!row?.prompt_version.endsWith(`/${GENERATION_PROMPT_VERSION}`)) return null;
  let character: unknown, validation: unknown;
  try {
    character = JSON.parse(row.character_json);
    validation = JSON.parse(row.validation_json);
  } catch {
    return null;
  }
  const candidate = schema.safeParse(character);
  const report = validationSchemaForBrief(ids).safeParse(validation);
  if (!candidate.success || !report.success) return null;
  const reconciled = reconcileGenerationValidation(brief, candidate.data, report.data);
  if (!reconciled.passed) return null;
  return {
    id: row.id,
    candidate: candidate.data,
    report: reconciled,
    modelRunId: row.model_run_metadata_id,
  };
}
