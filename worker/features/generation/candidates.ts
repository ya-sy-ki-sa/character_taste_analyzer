import { z } from "zod";
import type {
  AnyGeneratedCharacterCandidate,
  DarkGeneratedCharacterCandidate,
  GeneratedCharacterCandidate,
  GenerationValidationReport,
} from "../../../shared/contracts/generation";
import type { GenerationBrief } from "../../../shared/contracts/generation-brief";
import { deriveUuid, hmacHex, nowIso, sha256Hex } from "../../lib/crypto";
import {
  DARK_GENERATION_SYSTEM,
  GENERATION_REPAIR_INSTRUCTION,
  GENERATION_SYSTEM,
  generationValidationSystem,
} from "../../llm/prompts/generation";
import type { LlmProvider } from "../../llm/types";
import type { Env, GenerationWorkflowParams } from "../../types";
import { fakeCharacter, fakeDarkCharacter, fakeValidationReport } from "./deterministic";
import { persistModelRun } from "./model-runs";
import * as repository from "./repositories/candidates";
import { candidateSchemasForBrief, validationSchemaForBrief } from "./schemas";
import { inspectGenerationSimilarity, type SimilarityDocument } from "./similarity";
import type { CandidateResult, GenerationFence } from "./types";
import { reconcileGenerationValidation, validateGenerationCoverage } from "./validation";

// Responses API counts reasoning tokens toward this limit as well as the generated JSON.
const GENERATION_MAX_OUTPUT_TOKENS = 25_000;

export async function validateGeneratedCandidate(
  env: Env,
  llm: LlmProvider,
  ownerUserId: string,
  generationRequestId: string,
  brief: GenerationBrief,
  candidate: AnyGeneratedCharacterCandidate,
  stage: "initial" | "repaired",
  fence?: GenerationFence,
): Promise<GenerationValidationReport> {
  const deterministicViolations = validateGenerationCoverage(brief, candidate);
  const messages = [
    { role: "system" as const, content: generationValidationSystem(brief.analysisDomain) },
    {
      role: "user" as const,
      content: JSON.stringify({ brief, candidate, deterministicViolations }),
    },
  ];
  const inputHash = await sha256Hex(JSON.stringify(messages));
  const schema = validationSchemaForBrief(brief.preferenceSelections.map((item) => item.profileSnapshotItemId));
  const result = await llm.generateStructured({
    operation: "generation_validation",
    schemaName: "generation_validation_report",
    schemaVersion: "1.0",
    schema,
    jsonSchema: z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>,
    messages,
    maxOutputTokens: 30_000,
    temperature: 0,
    idempotencyKey: `${generationRequestId}:${brief.briefId}:candidate:1:validation:${inputHash}:${stage}`,
    safetyIdentifier: await hmacHex(env.AUTH_PEPPER, `openai-safety:${ownerUserId}`),
    fakeFactory: () => fakeValidationReport(brief, candidate),
  });
  const modelRunIds: string[] = [];
  for (const attempt of result.attempts ?? [{ output: result.value, metadata: result.metadata }])
    modelRunIds.push(
      await persistModelRun(
        env,
        ownerUserId,
        inputHash,
        attempt.output,
        attempt.metadata,
        "generation_validation",
        brief.analysisDomain,
      ),
    );
  const report = reconcileGenerationValidation(brief, candidate, result.value);
  const candidateHash = await sha256Hex(JSON.stringify(candidate));
  await repository
    .insertGenerationValidationRuns(
      env.DB,
      [
        crypto.randomUUID(),
        ownerUserId,
        generationRequestId,
        stage,
        candidateHash,
        report.passed ? "passed" : "violated",
        JSON.stringify(report),
        modelRunIds.at(-1) ?? null,
        nowIso(),
      ],
      fence,
    )
    .run();
  return report;
}

export async function generateCandidate(
  env: Env,
  llm: LlmProvider,
  params: GenerationWorkflowParams,
  brief: GenerationBrief,
  briefRowId: string,
  documents: SimilarityDocument[],
  fence?: GenerationFence,
): Promise<CandidateResult> {
  const { standard: standardSchema, dark: darkSchema } = candidateSchemasForBrief(
    briefRowId,
    brief.preferenceSelections.map((item) => item.profileSnapshotItemId),
  );
  const messages = [
    {
      role: "system" as const,
      content: params.analysisDomain === "dark" ? DARK_GENERATION_SYSTEM : GENERATION_SYSTEM,
    },
    {
      role: "user" as const,
      content: JSON.stringify({ brief }),
    },
  ];
  const inputHash = await sha256Hex(JSON.stringify(messages));
  const generated =
    params.analysisDomain === "dark"
      ? await llm.generateStructured({
          operation: "dark_character_generation",
          schemaName: "dark_generated_character",
          schemaVersion: "dark-1.0",
          schema: darkSchema,
          jsonSchema: z.toJSONSchema(darkSchema, { target: "draft-7" }) as Record<string, unknown>,
          messages,
          maxOutputTokens: GENERATION_MAX_OUTPUT_TOKENS,
          temperature: brief.mode === "faithful" ? 0.2 : brief.mode === "exploratory" ? 0.8 : 0.5,
          idempotencyKey: `${params.generationRequestId}:${briefRowId}:candidate:1:${inputHash}`,
          safetyIdentifier: await hmacHex(env.AUTH_PEPPER, `openai-safety:${params.ownerUserId}`),
          fakeFactory: () => fakeDarkCharacter(brief),
        })
      : await llm.generateStructured({
          operation: "character_generation",
          schemaName: "generated_character",
          schemaVersion: "1.0",
          schema: standardSchema,
          jsonSchema: z.toJSONSchema(standardSchema, { target: "draft-7" }) as Record<string, unknown>,
          messages,
          maxOutputTokens: GENERATION_MAX_OUTPUT_TOKENS,
          temperature: brief.mode === "faithful" ? 0.2 : brief.mode === "exploratory" ? 0.8 : 0.5,
          idempotencyKey: `${params.generationRequestId}:${briefRowId}:candidate:1:${inputHash}`,
          safetyIdentifier: await hmacHex(env.AUTH_PEPPER, `openai-safety:${params.ownerUserId}`),
          fakeFactory: () => fakeCharacter(brief),
        });
  const modelRunIds: string[] = [];
  for (const attempt of generated.attempts ?? [{ output: generated.value, metadata: generated.metadata }])
    modelRunIds.push(
      await persistModelRun(
        env,
        params.ownerUserId,
        inputHash,
        attempt.output,
        attempt.metadata,
        params.analysisDomain === "dark" ? "dark_character_generation" : "character_generation",
        params.analysisDomain,
      ),
    );
  let modelRunId = modelRunIds.at(-1);
  if (!modelRunId) throw new Error("MODEL_RUN_MISSING");
  let candidate: AnyGeneratedCharacterCandidate = generated.value;
  let report = await validateGeneratedCandidate(
    env,
    llm,
    params.ownerUserId,
    params.generationRequestId,
    brief,
    candidate,
    "initial",
    fence,
  );
  let similarity = await inspectGenerationSimilarity(env, params.ownerUserId, brief, candidate, documents);
  if (!report.passed || !similarity.passed) {
    await repository.updateJobs(env.DB, [nowIso(), params.jobId], fence).run();
    const repairMessages = [
      {
        role: "system" as const,
        content: params.analysisDomain === "dark" ? DARK_GENERATION_SYSTEM : GENERATION_SYSTEM,
      },
      {
        role: "user" as const,
        content: `${GENERATION_REPAIR_INSTRUCTION}\n${JSON.stringify({ brief, candidate, validationReport: report, similarityReport: similarity })}`,
      },
    ];
    const repairHash = await sha256Hex(JSON.stringify(repairMessages));
    const repaired =
      params.analysisDomain === "dark"
        ? await llm.generateStructured({
            operation: "generation_repair",
            schemaName: "dark_generated_character_repair",
            schemaVersion: "dark-1.0",
            schema: darkSchema,
            jsonSchema: z.toJSONSchema(darkSchema, { target: "draft-7" }) as Record<string, unknown>,
            messages: repairMessages,
            maxOutputTokens: GENERATION_MAX_OUTPUT_TOKENS,
            temperature: 0,
            idempotencyKey: `${params.generationRequestId}:${briefRowId}:candidate:1:constraint-repair:${repairHash}`,
            safetyIdentifier: await hmacHex(env.AUTH_PEPPER, `openai-safety:${params.ownerUserId}`),
            fakeFactory: () => candidate as DarkGeneratedCharacterCandidate,
          })
        : await llm.generateStructured({
            operation: "generation_repair",
            schemaName: "generated_character_repair",
            schemaVersion: "1.0",
            schema: standardSchema,
            jsonSchema: z.toJSONSchema(standardSchema, { target: "draft-7" }) as Record<string, unknown>,
            messages: repairMessages,
            maxOutputTokens: GENERATION_MAX_OUTPUT_TOKENS,
            temperature: 0,
            idempotencyKey: `${params.generationRequestId}:${briefRowId}:candidate:1:constraint-repair:${repairHash}`,
            safetyIdentifier: await hmacHex(env.AUTH_PEPPER, `openai-safety:${params.ownerUserId}`),
            fakeFactory: () => candidate as GeneratedCharacterCandidate,
          });
    const repairRunIds: string[] = [];
    for (const attempt of repaired.attempts ?? [{ output: repaired.value, metadata: repaired.metadata }])
      repairRunIds.push(
        await persistModelRun(
          env,
          params.ownerUserId,
          repairHash,
          attempt.output,
          attempt.metadata,
          "generation_repair",
          params.analysisDomain,
        ),
      );
    modelRunId = repairRunIds.at(-1) ?? modelRunId;
    candidate = repaired.value;
    report = await validateGeneratedCandidate(
      env,
      llm,
      params.ownerUserId,
      params.generationRequestId,
      brief,
      candidate,
      "repaired",
      fence,
    );
    similarity = await inspectGenerationSimilarity(env, params.ownerUserId, brief, candidate, documents);
  }
  return {
    id: await deriveUuid(env.AUTH_PEPPER, `candidate:${params.generationRequestId}:1`),
    candidate,
    report,
    similarity,
    modelRunId,
  };
}
