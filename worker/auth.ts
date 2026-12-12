import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { membershipTierForUser } from "./features/account/membership";
import { readSessionCookie, sessionCookie } from "./lib/cookies";
import { addDaysIso, constantTimeEqual, hmacHex, nowIso, sha256Hex } from "./lib/crypto";
import { first } from "./lib/db";
import { boundedInteger } from "./lib/numbers";
import * as repository from "./repositories/auth";
import type { AppEnv, Env, Session } from "./types";

type AppContext = Context<AppEnv>;
type SessionRow = {
  id: string;
  user_id: string;
  username: string;
  membership_tier: string;
  csrf_digest: string;
  expires_at: string;
};

export async function resolveSession(env: Env, cookieHeader?: string): Promise<Session | undefined> {
  const token = readSessionCookie(cookieHeader, env.ENVIRONMENT);
  if (!token) return undefined;
  const tokenDigest = await sha256Hex(token);
  const row = await first<SessionRow>(repository.selectSessions(env.DB, [tokenDigest, nowIso()]));
  if (!row) return undefined;
  const csrfToken = await hmacHex(env.AUTH_PEPPER, `csrf\u0000${token}`);
  const csrfDigest = await sha256Hex(csrfToken);
  if (!constantTimeEqual(csrfDigest, row.csrf_digest)) return undefined;
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    membershipTier: membershipTierForUser(row),
    csrfToken,
    expiresAt: row.expires_at,
  };
}

export const sessionMiddleware = createMiddleware<AppEnv>(async (context, next) => {
  const token = readSessionCookie(context.req.header("Cookie"), context.env.ENVIRONMENT);
  let session = await resolveSession(context.env, context.req.header("Cookie"));
  if (session && token) {
    const sessionDays = boundedInteger(context.env.SESSION_DAYS, 30, { max: 90 });
    const renewalDays = boundedInteger(context.env.SESSION_RENEWAL_DAYS, 7, { max: sessionDays });
    if (Date.parse(session.expiresAt) - Date.now() <= renewalDays * 86_400_000) {
      const expiresAt = addDaysIso(sessionDays);
      const now = nowIso();
      await repository.updateSessions(context.env.DB, [expiresAt, now, session.id, session.expiresAt]).run();
      context.header("Set-Cookie", sessionCookie(token, sessionDays * 86_400, context.env.ENVIRONMENT));
      session = { ...session, expiresAt };
    }
    context.set("session", session);
  }
  await next();
});

async function consumeRateLimit(env: Env, scope: string, subject: string, maximum: number, seconds: number) {
  const epoch = Math.floor(Date.now() / 1_000 / seconds) * seconds;
  const bucketKey = await hmacHex(env.AUTH_PEPPER, `rate\u0000${scope}\u0000${subject}\u0000${epoch}`);
  const startedAt = new Date(epoch * 1_000).toISOString();
  const expiresAt = new Date((epoch + seconds * 2) * 1_000).toISOString();
  const result = await repository
    .insertRequestRateLimits(env.DB, [bucketKey, startedAt, expiresAt, nowIso()])
    .first<{ count: number }>();
  if ((result?.count ?? 0) > maximum) throw new HTTPException(429, { message: "短時間にリクエストが集中しています" });
}

export const rateLimitMiddleware = createMiddleware<AppEnv>(async (context, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(context.req.method)) return next();
  const ip = context.req.header("CF-Connecting-IP") || context.req.header("X-Real-IP") || "local";
  const session = context.get("session");
  if (session) {
    await Promise.all([
      consumeRateLimit(context.env, "ip", ip, boundedInteger(context.env.IP_WRITE_LIMIT_PER_MIN, 120), 60),
      consumeRateLimit(
        context.env,
        "user",
        session.userId,
        boundedInteger(context.env.USER_WRITE_LIMIT_PER_MIN, 60),
        60,
      ),
    ]);
  } else {
    await consumeRateLimit(context.env, "public", ip, boundedInteger(context.env.PUBLIC_WRITE_LIMIT_10_MIN, 30), 600);
  }
  await next();
});

export function requireSession(context: AppContext): Session {
  const session = context.get("session");
  if (!session) throw new HTTPException(401, { message: "ログインが必要です" });
  return session;
}

export const csrfMiddleware = createMiddleware<AppEnv>(async (context, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(context.req.method)) return next();
  const origin = context.req.header("Origin");
  const expected = context.env.APP_ORIGIN || new URL(context.req.url).origin;
  if (!origin) throw new HTTPException(403, { message: "ORIGIN_REQUIRED" });
  if (origin !== expected) throw new HTTPException(403, { message: "ORIGIN_DENIED" });
  const session = context.get("session");
  if (session) {
    const csrf = context.req.header("X-CSRF-Token");
    if (!csrf || !constantTimeEqual(csrf, session.csrfToken))
      throw new HTTPException(403, { message: "セキュリティトークンが無効です" });
  }
  await next();
});

export async function verifyTurnstile(
  env: Env,
  token: string | undefined,
  expectedAction: "signup" | "login",
  remoteIp?: string,
): Promise<void> {
  if (env.ENVIRONMENT === "local" && (env.LLM_PROVIDER === "replay" || env.LLM_PROVIDER === "fake")) return;
  if (!env.TURNSTILE_SECRET) {
    if (env.ENVIRONMENT === "production") throw new HTTPException(503, { message: "Turnstileが設定されていません" });
    return;
  }
  if (!token || token.length > 2048) throw new HTTPException(400, { message: "ボット確認を完了してください" });
  let expectedHostname: string;
  try {
    const origin = new URL(env.APP_ORIGIN ?? "");
    if (!origin.hostname || !["http:", "https:"].includes(origin.protocol)) throw new Error("APP_ORIGIN_INVALID");
    expectedHostname = origin.hostname;
  } catch {
    throw new HTTPException(503, { message: "ボット確認が設定されていません" });
  }
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);
  let result: unknown;
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("SITEVERIFY_HTTP_ERROR");
    result = await response.json();
  } catch {
    throw new HTTPException(503, { message: "ボット確認に接続できません。時間をおいて再試行してください" });
  }
  if (
    typeof result !== "object" ||
    result === null ||
    !("success" in result) ||
    result.success !== true ||
    !("action" in result) ||
    result.action !== expectedAction ||
    !("hostname" in result) ||
    result.hostname !== expectedHostname
  ) {
    throw new HTTPException(400, { message: "ボット確認に失敗しました。再試行してください" });
  }
}

export async function enforceQuota(env: Env, userId: string, capability: "analysis" | "generation"): Promise<void> {
  const date = nowIso().slice(0, 10);
  const limit = boundedInteger(
    capability === "analysis" ? env.ANALYSIS_DAILY_QUOTA : env.GENERATION_DAILY_QUOTA,
    capability === "analysis" ? 30 : 10,
  );
  const result = await repository
    .insertUsageDaily(env.DB, [date, userId, capability, nowIso()])
    .first<{ count: number }>();
  if ((result?.count ?? 0) > limit) {
    await repository.updateUsageDaily(env.DB, [date, userId, capability]).run();
    throw new HTTPException(429, { message: `本日の${capability === "analysis" ? "解析" : "生成"}上限に達しました` });
  }
}
