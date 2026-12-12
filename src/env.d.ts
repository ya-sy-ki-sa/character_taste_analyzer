/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  turnstile?: {
    render(
      element: HTMLElement,
      options: {
        sitekey: string;
        action?: "signup" | "login";
        callback(token: string): void;
        "expired-callback"(): void;
        "error-callback"(): void;
        theme?: "light" | "dark" | "auto";
        language?: string;
      },
    ): string;
    reset(widgetId: string): void;
    remove(widgetId: string): void;
  };
}
