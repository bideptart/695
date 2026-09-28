import { Turnstile, type TurnstileHandle } from "@/hooks/use-turnstile";
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

type BridgeMessage =
  | { type: "turnstile-reset" }
  | { type: "turnstile-ping" }
  | { type: string; [key: string]: unknown };

type ReactNativeWebViewBridge = {
  postMessage?: (message: string) => void;
};

declare global {
  interface Window {
    ReactNativeWebView?: ReactNativeWebViewBridge;
  }
}

const SUPPORTED_LANGUAGES = new Set<string>(["en", "es", "ar"]);

const getBridgeLanguage = (value: string | null) => {
  const normalized = String(value || "").toLowerCase().split("-")[0];
  return SUPPORTED_LANGUAGES.has(normalized) ? normalized : "en";
};

const getBridgeTheme = (value: string | null) => {
  const normalized = String(value || "").toLowerCase();
  if (normalized === "light" || normalized === "dark" || normalized === "auto") {
    return normalized;
  }
  return "light";
};

const postBridgeMessage = (message: Record<string, unknown>) => {
  const payload = JSON.stringify(message);
  const bridgeWindow = window as Window & {
    ReactNativeWebView?: ReactNativeWebViewBridge;
  };

  bridgeWindow.ReactNativeWebView?.postMessage?.(payload);
  window.parent?.postMessage?.(payload, "*");
};

export default function TurnstileBridgePage() {
  const [params] = useSearchParams();
  const turnstileRef = useRef<TurnstileHandle | null>(null);

  const language = getBridgeLanguage(params.get("lang"));
  const theme = getBridgeTheme(params.get("theme"));

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }, [language]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      let data: BridgeMessage | null = null;

      if (typeof event.data === "string") {
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }
      } else if (typeof event.data === "object" && event.data) {
        data = event.data as BridgeMessage;
      }

      if (data?.type === "turnstile-reset") {
        turnstileRef.current?.reset();
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  useEffect(() => {
    postBridgeMessage({
      type: "turnstile-ready",
      theme,
      language,
    });
  }, [language, theme]);

  const handleVerify = (token: string) => {
    postBridgeMessage({ type: "turnstile-token", token });
  };

  const handleExpire = () => {
    postBridgeMessage({ type: "turnstile-expired" });
  };

  const handleError = () => {
    postBridgeMessage({ type: "turnstile-error" });
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-transparent p-0 m-0 overflow-hidden">
      <Turnstile
        ref={turnstileRef}
        onVerify={handleVerify}
        onExpire={handleExpire}
        onError={handleError}
        theme={theme as "light" | "dark" | "auto"}
        language={language}
        showStatusText={false}
        className="block w-auto min-h-[65px]"
      />
    </div>
  );
}
