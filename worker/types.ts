export type WorkflowBinding<T> = {
  create(options: { id: string; params: T }): Promise<{ id: string }>;
  get(id: string): Promise<{ id: string }>;
};

export type AiBinding = {
  run(model: string, input: Record<string, unknown>, options: { gateway: { id: string } }): Promise<unknown>;
};

export type CharacterAnalysisWorkflowParams = {
  jobId: string;
  ownerUserId: string;
  entryId: string;
  stage: "understanding" | "preference";
  refinementId?: string;
  inputGeneration: number;
  analysisDomain: AnalysisDomain;
};

export type GenerationWorkflowParams = {
  jobId: string;
  ownerUserId: string;
  generationRequestId: string;
  inputGeneration: number;
  analysisDomain: AnalysisDomain;
};

export type ProfileRebuildWorkflowParams = {
  jobId: string;
  ownerUserId: string;
  desiredGeneration: number;
};

export type ExportWorkflowParams = {
  jobId: string;
  ownerUserId: string;
  exportId: string;
};

// Wrangler supplies the binding names and each Workflow entrypoint's payload.
// Local fakes implement only the operations used by the application.
type WorkflowBindings = {
  [K in keyof Cloudflare.Env as K extends `${string}_WORKFLOW` ? K : never]?: Cloudflare.Env[K] extends Workflow<
    infer P
  >
    ? WorkflowBinding<P>
    : never;
};

type RequiredVars =
  | "LLM_MODEL"
  | "EMBEDDING_MODEL"
  | "ANALYSIS_DAILY_QUOTA"
  | "GENERATION_DAILY_QUOTA"
  | "SESSION_DAYS";
type RuntimeVars = {
  [K in keyof Cloudflare.Env as Cloudflare.Env[K] extends string ? K : never]: string;
};

export type Env = Pick<Cloudflare.Env, "DB" | "ENVIRONMENT"> &
  Partial<Pick<Cloudflare.Env, "EXPORTS">> &
  WorkflowBindings &
  Pick<RuntimeVars, RequiredVars> &
  Partial<RuntimeVars> & {
    AI?: AiBinding;
    AUTH_PEPPER: string;
    TURNSTILE_SECRET?: string;
    LLM_PROVIDER: "openai" | "workers_ai" | "replay" | "fake";
    LLM_FALLBACK_PROVIDER?: "openai" | "workers_ai" | "replay" | "fake" | "";
    OPENAI_API_KEY?: string;
    MODERATION_PROVIDER?: "openai" | "fake";
    AI_GATEWAY_ACCOUNT_ID?: string;
    AI_GATEWAY_TOKEN?: string;
    GENERATION_JEV_MODE?: "off" | "shadow" | "guarded";
    JEV_PROVIDER?: "typesafe" | "fake" | "replay";
    EMBEDDING_PROVIDER: "openai" | "workers_ai" | "fake";
  };

export type Session = {
  id: string;
  userId: string;
  username: string;
  membershipTier: MembershipTier;
  csrfToken: string;
  expiresAt: string;
};

export type AppEnv = { Bindings: Env; Variables: AppVariables };

export type AppVariables = {
  requestId: string;
  session?: Session;
};

import type { AnalysisDomain } from "../shared/analysis-domain";
import type { MembershipTier } from "../shared/membership";
