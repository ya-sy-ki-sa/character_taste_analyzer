import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "browser",
          environment: "jsdom",
          setupFiles: ["./tests/setup.ts"],
          include: ["tests/**/*.test.tsx", "tests/http.test.ts"],
        },
      },
      {
        test: { name: "server", environment: "node", include: ["tests/**/*.test.ts"], exclude: ["tests/http.test.ts"] },
      },
    ],
    coverage: {
      reporter: ["text", "json", "html", "lcovonly"],
      include: [
        "shared/contracts/**/*.ts",
        "shared/entry-input.ts",
        "src/lib/**/*.ts",
        "src/features/entries/{CustomizationDeltaControls,DarkContextFields,EvidenceList,PreferenceAssertionControls,ReanalysisModal,ValueStanceControls}.tsx",
        "src/features/entries/presentation.ts",
        "src/features/generation/{GenerationConditions.tsx,feedback-settings.ts}",
        "worker/auth.ts",
        "worker/lib/cookies.ts",
        "worker/features/analysis/deterministic.ts",
        "worker/features/generation/{candidates,deterministic}.ts",
        "worker/features/profile/projection.ts",
        "worker/llm/{prompts/understanding,routing}.ts",
        "worker/runtime/delivery.ts",
        "src/App.tsx",
        "src/features/entries/ResponseChannelPicker.tsx",
        "worker/features/profile/attribute-labels.ts",
        "worker/lib/crypto.ts",
        "worker/llm/response.ts",
        "worker/platform/provenance/urls.ts",
        "scripts/sonar.mjs",
        "scripts/check-secrets.mjs",
        "scripts/lib/git.mjs",
        "evaluation/live-personas/grading.mjs",
        "worker/lib/numbers.ts",
        "worker/features/analysis/result-policy.ts",
        "worker/features/generation/validation.ts",
        "worker/features/jobs/policy.ts",
        "worker/features/profile/context.ts",
        "worker/platform/provenance/verifier.ts",
        "worker/platform/quota/policy.ts",
      ],
      thresholds: {
        statements: 80,
        branches: 75,
        functions: 80,
        lines: 80,
        "worker/{features/generation/validation,features/jobs/policy,platform/provenance/verifier,platform/quota/policy}.ts":
          {
            branches: 90,
          },
      },
    },
  },
});
