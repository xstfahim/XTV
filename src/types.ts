export type ConnectionState = "online" | "reconnecting" | "offline";

export interface ServerHealth {
  online: boolean;
  url: string;
  statusCode: number | null;
  latencyMs: number | null;
  message: string;
  checkedAtMs: number;
}

export type StreamType = "hls" | "html5";

export interface Channel {
  id: string;
  number: number;
  name: string;
  url: string;
  category: string;
  logo: string | null;
  streamType: StreamType;
}

export interface ChannelCatalog {
  sourceUrl: string;
  format: string;
  channels: Channel[];
  categories: string[];
  warning: string | null;
}

export type ServerScheme = "http" | "https";

export interface AppSettings {
  serverScheme: ServerScheme;
  serverHost: string;
  serverPort: string;
  playlistPath: string;
  lastChannelId: string | null;
  lastChannelUrl: string | null;
  volume: number;
  muted: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  serverScheme: "http",
  serverHost: "10.0.0.1",
  serverPort: "",
  playlistPath: "",
  lastChannelId: null,
  lastChannelUrl: null,
  volume: 0.85,
  muted: false,
};

export function buildServerBaseUrl(settings: Pick<AppSettings, "serverScheme" | "serverHost" | "serverPort">): string {
  const host = settings.serverHost.trim() || "10.0.0.1";
  const port = settings.serverPort.trim();
  const isDefaultPort =
    (settings.serverScheme === "http" && port === "80") ||
    (settings.serverScheme === "https" && port === "443") ||
    port === "";

  const cleanHost = host.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return `${settings.serverScheme}://${cleanHost}${isDefaultPort ? "" : `:${port}`}`;
}

export function buildChannelsEndpointUrl(settings: AppSettings): string {
  const base = buildServerBaseUrl(settings);
  const path = settings.playlistPath.trim();
  if (!path) return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
