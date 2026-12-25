import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, X, XCircle } from "lucide-react";
import { checkServerHealth } from "../lib/tauri";
import {
  buildServerBaseUrl,
  type AppSettings,
  type ServerHealth,
  type ServerScheme,
} from "../types";

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => void;
}

export function SettingsModal({
  open,
  settings,
  onClose,
  onSave,
}: SettingsModalProps) {
  const [scheme, setScheme] = useState<ServerScheme>(settings.serverScheme);
  const [host, setHost] = useState(settings.serverHost);
  const [port, setPort] = useState(settings.serverPort);
  const [playlistPath, setPlaylistPath] = useState(settings.playlistPath);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ServerHealth | null>(null);
  void validationError;

  useEffect(() => {
    if (!open) return;
    setScheme(settings.serverScheme);
    setHost(settings.serverHost);
    setPort(settings.serverPort);
    setPlaylistPath(settings.playlistPath);
    setValidationError(null);
    setTestResult(null);
  }, [open, settings]);

  if (!open) return null;

  const validate = (): boolean => {
    const cleanHost = host.trim();
    if (!cleanHost) {
      setValidationError("Enter a server IP address or hostname.");
      return false;
    }
    if (port.trim()) {
      const numeric = Number(port.trim());
      if (!Number.isInteger(numeric) || numeric < 1 || numeric > 65535) {
        setValidationError("Port must be a number between 1 and 65535.");
        return false;
      }
    }
    setValidationError(null);
    return true;
  };

  const handleTestConnection = async () => {
    if (!validate()) return;
    setTesting(true);
    setTestResult(null);
    try {
      const url = buildServerBaseUrl({
        serverScheme: scheme,
        serverHost: host,
        serverPort: port,
      });
      const result = await checkServerHealth(url);
      setTestResult(result);
    } catch (err) {
      setTestResult({
        online: false,
        url: host,
        statusCode: null,
        latencyMs: null,
        message: err instanceof Error ? err.message : String(err),
        checkedAtMs: Date.now(),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    onSave({
      serverScheme: scheme,
      serverHost: host.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, ""),
      serverPort: port.trim(),
      playlistPath: playlistPath.trim(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#08090C]/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#232734] bg-[#0F1116] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#232734] px-5 py-4">
          <div>
            <h2
              id="settings-title"
              className="font-display text-base font-semibold text-[#EEF0F4]"
            >
              Preferences
            </h2>
            <p className="mt-0.5 text-xs text-[#8A93A6]">
              Configure your TV connection details.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8A93A6] transition-colors hover:bg-[#171A22] hover:text-[#EEF0F4]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-1 block">
              <span className="mb-1.5 block text-xs font-medium text-[#8A93A6]">
                Protocol
              </span>
              <select
                value={scheme}
                onChange={(e) => setScheme(e.target.value as ServerScheme)}
                className="w-full rounded-lg border border-[#232734] bg-[#171A22] px-2.5 py-2 text-sm text-[#EEF0F4] focus:border-[#38BDF8] focus:outline-none"
              >
                <option value="http">http://</option>
                <option value="https">https://</option>
              </select>
            </label>

            <label className="col-span-2 block">
              <span className="mb-1.5 block text-xs font-medium text-[#8A93A6]">
                Server IP / Host
              </span>
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="10.0.0.1"
                className="w-full rounded-lg border border-[#232734] bg-[#171A22] px-3 py-2 font-mono text-sm text-[#EEF0F4] placeholder-[#8A93A6]/60 focus:border-[#38BDF8] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-1 block">
              <span className="mb-1.5 block text-xs font-medium text-[#8A93A6]">
                Port (optional)
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="80"
                className="w-full rounded-lg border border-[#232734] bg-[#171A22] px-3 py-2 font-mono text-sm text-[#EEF0F4] placeholder-[#8A93A6]/60 focus:border-[#38BDF8] focus:outline-none"
              />
            </label>

            <label className="col-span-2 block">
              <span className="mb-1.5 block text-xs font-medium text-[#8A93A6]">
                Channel list path (optional)
              </span>
              <input
                type="text"
                value={playlistPath}
                onChange={(e) => setPlaylistPath(e.target.value)}
                placeholder="/tv_channels.json or /playlist.m3u"
                className="w-full rounded-lg border border-[#232734] bg-[#171A22] px-3 py-2 font-mono text-sm text-[#EEF0F4] placeholder-[#8A93A6]/60 focus:border-[#38BDF8] focus:outline-none"
              />
            </label>
          </div>

          {testResult && (
            <div
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                testResult.online
                  ? "border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]"
                  : "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444]"
              }`}
            >
              {testResult.online ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span className="flex-1">
                {testResult.online
                  ? "Connection successful."
                  : "Could not connect. Check the address and try again."}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232734] bg-[#171A22] px-3 py-2 text-xs font-medium text-[#EEF0F4] transition-colors hover:bg-[#1E222D] disabled:opacity-50"
            >
              {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Test connection
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-3 py-2 text-xs font-medium text-[#8A93A6] transition-colors hover:bg-[#171A22] hover:text-[#EEF0F4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#08090C] transition-opacity hover:opacity-90"
              >
                Save changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
