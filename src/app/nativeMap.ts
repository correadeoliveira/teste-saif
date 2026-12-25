// Only the packaged map has a native host. Browser builds keep their own APIs.
export const embedded = import.meta.env.MODE === "saifen-mobile";

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (data: string) => void };
  }
}

export function sendToApp(message: object) {
  if (embedded) window.ReactNativeWebView?.postMessage(JSON.stringify(message));
}

export type MapFix = {
  lat: number; lng: number; accuracy?: number; at: number; center: boolean;
};
