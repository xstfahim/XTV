import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ChannelCatalog, ServerHealth } from "../types";

export const HEALTH_UPDATE_EVENT = "server-health-update";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function checkServerHealth(url: string): Promise<ServerHealth> {
  if (!isTauriRuntime()) {
    return {
      online: false,
      url,
      statusCode: null,
      latencyMs: null,
      message: "Run inside the Tauri desktop window to probe the LAN server.",
      checkedAtMs: Date.now(),
    };
  }
  return invoke<ServerHealth>("check_server_health", { url });
}

export async function fetchChannels(url: string): Promise<ChannelCatalog> {
  if (!isTauriRuntime()) {
    throw new Error("Tauri backend unavailable in standalone browser preview.");
  }
  return invoke<ChannelCatalog>("fetch_channels", { url });
}

export async function listenForHealthUpdates(
  handler: (health: ServerHealth) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<ServerHealth>(HEALTH_UPDATE_EVENT, (event) => {
    handler(event.payload);
  });
}

export async function setNativeFullscreen(enable: boolean): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      const appWindow = getCurrentWindow();
      await appWindow.setFullscreen(enable);
      return await appWindow.isFullscreen();
    } catch {
      // Fall through to WebView Fullscreen API.
    }
  }

  try {
    if (enable && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      return true;
    }
    if (!enable && document.fullscreenElement) {
      await document.exitFullscreen();
      return false;
    }
  } catch {
    return Boolean(document.fullscreenElement);
  }
  return enable;
}

export async function isNativeFullscreen(): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      return await getCurrentWindow().isFullscreen();
    } catch {
      return Boolean(document.fullscreenElement);
    }
  }
  return Boolean(document.fullscreenElement);
}
