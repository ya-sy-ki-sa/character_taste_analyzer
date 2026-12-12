import { useEffect, useRef, useState } from "react";

type Props = {
  action: "signup" | "login";
  onToken(token: string | undefined): void;
  resetKey: number;
};

let scriptPromise: Promise<void> | undefined;
const sitekey = import.meta.env.VITE_TURNSTILE_SITE_KEY;

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  const loading = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-turnstile="true"]');
    const script = existing ?? document.createElement("script");
    const timeout = window.setTimeout(fail, 10_000);
    function cleanup() {
      window.clearTimeout(timeout);
      script.removeEventListener("load", loaded);
      script.removeEventListener("error", fail);
    }
    function fail() {
      cleanup();
      script.remove();
      reject(new Error("Turnstileの読込に失敗しました"));
    }
    function loaded() {
      if (!window.turnstile) {
        fail();
        return;
      }
      cleanup();
      resolve();
    }
    script.addEventListener("load", loaded);
    script.addEventListener("error", fail);
    if (!existing) {
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.dataset.turnstile = "true";
      document.head.appendChild(script);
    }
  });
  scriptPromise = loading.catch((error) => {
    scriptPromise = undefined;
    throw error;
  });
  return scriptPromise;
}

export function Turnstile({ action, onToken, resetKey }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);
  const lastResetKey = useRef(resetKey);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: A retry must restart loading after a script failure.
  useEffect(() => {
    if (!sitekey || !container.current) {
      onToken(undefined);
      return;
    }
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !container.current || !window.turnstile) return;
        widgetId.current = window.turnstile.render(container.current, {
          sitekey,
          action,
          callback: (token) => {
            setError(undefined);
            onToken(token);
          },
          "expired-callback": () => {
            onToken(undefined);
            setError("ボット確認の期限が切れました。もう一度確認してください。");
            if (widgetId.current !== undefined) window.turnstile?.reset(widgetId.current);
          },
          "error-callback": () => {
            onToken(undefined);
            setError("ボット確認に失敗しました。再試行してください。");
          },
          theme: "light",
          language: "ja",
        });
      })
      .catch(() => {
        if (cancelled) return;
        onToken(undefined);
        setError("ボット確認を読み込めませんでした。接続を確認して再試行してください。");
      });
    return () => {
      cancelled = true;
      if (widgetId.current !== undefined && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = undefined;
    };
  }, [action, onToken, reloadKey]);

  useEffect(() => {
    if (lastResetKey.current === resetKey) return;
    lastResetKey.current = resetKey;
    onToken(undefined);
    if (widgetId.current !== undefined) window.turnstile?.reset(widgetId.current);
  }, [onToken, resetKey]);

  if (!sitekey) return null;
  return (
    <section className="turnstile" aria-label="ボット確認">
      <div ref={container} />
      {error && (
        <div role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              setError(undefined);
              onToken(undefined);
              if (widgetId.current !== undefined && window.turnstile) window.turnstile.reset(widgetId.current);
              else setReloadKey((value) => value + 1);
            }}
          >
            ボット確認を再試行
          </button>
        </div>
      )}
    </section>
  );
}
