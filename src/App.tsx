import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanelLeft, RefreshCw, Settings, Tv } from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { VideoPlayer, type VideoPlayerHandle } from "./components/VideoPlayer";
import { SettingsModal } from "./components/SettingsModal";
import { loadSettings, saveSettingsPatch } from "./lib/store";
import {
  checkServerHealth,
  fetchChannels,
  isNativeFullscreen,
  listenForHealthUpdates,
  setNativeFullscreen,
} from "./lib/tauri";
import {
  buildChannelsEndpointUrl,
  buildServerBaseUrl,
  DEFAULT_SETTINGS,
  type AppSettings,
  type Channel,
  type ConnectionState,
} from "./types";

const HEALTH_POLL_ONLINE_MS = 30_000;
const HEALTH_POLL_OFFLINE_MS = 10_000;

export function App() {
  const playerRef = useRef<VideoPlayerHandle | null>(null);
  const osdTimerRef = useRef<number | null>(null);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [connectionState, setConnectionState] =
    useState<ConnectionState>("reconnecting");
  const [_latencyMs, setLatencyMs] = useState<number | null>(null);
  const [_statusDetail, setStatusDetail] = useState<string>("Checking server…");

  const [channels, setChannels] = useState<Channel[]>([]);
  const [categories, setCategories] = useState<string[]>(["All"]);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [loadingChannels, setLoadingChannels] = useState<boolean>(false);
  const [channelError, setChannelError] = useState<string | null>(null);

  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(
    () => typeof window === "undefined" || window.innerWidth >= 900,
  );
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [osdMessage, setOsdMessage] = useState<string | null>(null);

  const serverBaseUrl = useMemo(
    () => buildServerBaseUrl(settings),
    [settings.serverScheme, settings.serverHost, settings.serverPort],
  );
  const channelsEndpointUrl = useMemo(
    () => buildChannelsEndpointUrl(settings),
    [settings],
  );

  const showOsd = useCallback((message: string) => {
    setOsdMessage(message);
    if (osdTimerRef.current !== null) {
      window.clearTimeout(osdTimerRef.current);
    }
    osdTimerRef.current = window.setTimeout(() => {
      setOsdMessage(null);
    }, 1800);
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    void saveSettingsPatch(patch);
  }, []);

  // Load persisted settings from tauri-plugin-store on mount.
  useEffect(() => {
    let active = true;
    void loadSettings().then((loaded) => {
      if (!active) return;
      setSettings(loaded);
      setSettingsLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Responsive sidebar collapse when viewport shrinks.
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 760) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Sync fullscreen state when changed via Escape or OS chrome.
  useEffect(() => {
    const onFsChange = () => {
      void isNativeFullscreen().then(setIsFullscreen);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return channels.filter((ch) => {
      const catMatch =
        selectedCategory === "All" || ch.category === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.category.toLowerCase().includes(q) ||
        String(ch.number).includes(q)
      );
    });
  }, [channels, selectedCategory, searchQuery]);

  const activeChannel = useMemo(
    () => channels.find((ch) => ch.id === activeChannelId) ?? null,
    [channels, activeChannelId],
  );

  const selectChannel = useCallback(
    (channel: Channel, notify = true) => {
      setActiveChannelId(channel.id);
      updateSettings({
        lastChannelId: channel.id,
        lastChannelUrl: channel.url,
      });
      if (notify) {
        showOsd(`CH ${String(channel.number).padStart(3, "0")} · ${channel.name}`);
      }
    },
    [showOsd, updateSettings],
  );

  const syncWithServer = useCallback(
    async (isManualRetry = false) => {
      if (!settingsLoaded) return;
      if (isManualRetry || connectionState === "offline") {
        setConnectionState("reconnecting");
      }

      try {
        const health = await checkServerHealth(serverBaseUrl);
        setLatencyMs(health.latencyMs);
        setStatusDetail(health.message);

        if (!health.online) {
          setConnectionState("offline");
          setChannelError(health.message);
          return;
        }

        setConnectionState("online");

        // Load channel list when empty or on explicit manual retry.
        if (isManualRetry || channels.length === 0) {
          setLoadingChannels(true);
          setChannelError(null);
          try {
            const catalog = await fetchChannels(channelsEndpointUrl);
            setChannels(catalog.channels);
            setCategories(catalog.categories);
            setSelectedCategory((prev) =>
              catalog.categories.includes(prev) ? prev : "All",
            );

            setActiveChannelId((current) => {
              if (
                current &&
                catalog.channels.some((c) => c.id === current)
              ) {
                return current;
              }
              const restored =
                catalog.channels.find(
                  (c) =>
                    c.id === settings.lastChannelId ||
                    c.url === settings.lastChannelUrl,
                ) ?? catalog.channels[0];
              return restored ? restored.id : null;
            });
          } catch (err) {
            setChannelError(
              err instanceof Error ? err.message : String(err),
            );
          } finally {
            setLoadingChannels(false);
          }
        }
      } catch (err) {
        setConnectionState("offline");
        setLatencyMs(null);
        setStatusDetail(err instanceof Error ? err.message : String(err));
      }
    },
    [
      settingsLoaded,
      serverBaseUrl,
      channelsEndpointUrl,
      connectionState,
      channels.length,
      settings.lastChannelId,
      settings.lastChannelUrl,
    ],
  );

  // Listen to startup health event emitted by Rust backend.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listenForHealthUpdates((health) => {
      setLatencyMs(health.latencyMs);
      setStatusDetail(health.message);
      setConnectionState(health.online ? "online" : "offline");
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  // Initial fetch & health check whenever server URL settings change.
  useEffect(() => {
    if (!settingsLoaded) return;
    setChannels([]);
    setCategories(["All"]);
    setSelectedCategory("All");
    setChannelError(null);
    void syncWithServer(true);
    // Intentionally keyed on endpoint URL changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsLoaded, serverBaseUrl, channelsEndpointUrl]);

  // Periodic background health check & auto-retry when offline.
  useEffect(() => {
    if (!settingsLoaded) return;
    const intervalMs =
      connectionState === "online"
        ? HEALTH_POLL_ONLINE_MS
        : HEALTH_POLL_OFFLINE_MS;
    const timer = window.setInterval(() => {
      void syncWithServer(false);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [settingsLoaded, connectionState, syncWithServer]);

  const stepChannel = useCallback(
    (delta: 1 | -1) => {
      const list = filteredChannels.length > 0 ? filteredChannels : channels;
      if (list.length === 0) return;
      const idx = list.findIndex((c) => c.id === activeChannelId);
      const nextIdx =
        idx === -1 ? 0 : (idx + delta + list.length) % list.length;
      selectChannel(list[nextIdx], true);
    },
    [filteredChannels, channels, activeChannelId, selectChannel],
  );

  const handleToggleFullscreen = useCallback(() => {
    void (async () => {
      const current = await isNativeFullscreen();
      const updated = await setNativeFullscreen(!current);
      setIsFullscreen(updated);
    })();
  }, []);

  const handleVolumeChange = useCallback(
    (nextVolume: number) => {
      const clamped = Math.min(1, Math.max(0, nextVolume));
      const muted = clamped === 0;
      updateSettings({ volume: clamped, muted });
      showOsd(`Volume ${Math.round(clamped * 100)}%`);
    },
    [showOsd, updateSettings],
  );

  const handleToggleMute = useCallback(() => {
    const nextMuted = !settings.muted;
    updateSettings({ muted: nextMuted });
    showOsd(
      nextMuted ? "Muted" : `Volume ${Math.round(settings.volume * 100)}%`,
    );
  }, [settings.muted, settings.volume, showOsd, updateSettings]);

  // Global keyboard shortcuts (Space, F, M, Up/Down, Left/Right, R, Esc).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (event.key === "Escape") {
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (isFullscreen) {
          void setNativeFullscreen(false).then(setIsFullscreen);
        }
        return;
      }

      if (settingsOpen || isEditable) return;

      switch (event.code) {
        case "Space":
          event.preventDefault();
          playerRef.current?.togglePlayPause();
          break;
        case "KeyF":
          event.preventDefault();
          handleToggleFullscreen();
          break;
        case "KeyM":
          event.preventDefault();
          handleToggleMute();
          break;
        case "ArrowUp":
          event.preventDefault();
          handleVolumeChange(settings.volume + 0.05);
          break;
        case "ArrowDown":
          event.preventDefault();
          handleVolumeChange(settings.volume - 0.05);
          break;
        case "ArrowLeft":
          event.preventDefault();
          stepChannel(-1);
          break;
        case "ArrowRight":
          event.preventDefault();
          stepChannel(1);
          break;
        case "KeyR":
          event.preventDefault();
          void syncWithServer(true);
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    settingsOpen,
    isFullscreen,
    settings.volume,
    handleToggleFullscreen,
    handleToggleMute,
    handleVolumeChange,
    stepChannel,
    syncWithServer,
  ]);

  useEffect(() => {
    return () => {
      if (osdTimerRef.current !== null) {
        window.clearTimeout(osdTimerRef.current);
      }
    };
  }, []);

  const statusMeta = useMemo(() => {
    if (connectionState === "online") {
      return {
        label: "Online",
        dot: "bg-[#22C55E]",
        pill: "border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]",
      };
    }
    if (connectionState === "reconnecting") {
      return {
        label: "Reconnecting",
        dot: "bg-[#F59E0B]",
        pill: "border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]",
      };
    }
    return {
      label: "Offline",
      dot: "bg-[#EF4444]",
      pill: "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444]",
    };
  }, [connectionState]);

  return (
    <div className="flex h-full w-full flex-col bg-[#08090C] text-[#EEF0F4]">
      {/* Top telemetry header (hidden in fullscreen for unobstructed viewing) */}
      {!isFullscreen && (
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#232734] bg-[#0F1116] px-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? "Hide channel sidebar" : "Show channel sidebar"}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8A93A6] transition-colors hover:bg-[#171A22] hover:text-[#EEF0F4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
            >
              <PanelLeft className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#38BDF8]/15 text-[#38BDF8] ring-1 ring-[#38BDF8]/30">
                <Tv className="h-3.5 w-3.5" />
              </div>
              <span className="font-display text-sm font-semibold tracking-wide text-[#EEF0F4]">
                XTV
              </span>
            </div>

            <div className="hidden h-4 w-px bg-[#232734] sm:block" />

            {/* Live connection status pill */}
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.pill}`}
            >
              <span className="relative flex h-2 w-2">
                {connectionState === "online" && (
                  <span
                    className={`signal-ping absolute inline-flex h-full w-full rounded-full ${statusMeta.dot}`}
                  />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${statusMeta.dot}`}
                />
              </span>
              <span>{statusMeta.label}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void syncWithServer(true)}
              disabled={connectionState === "reconnecting" && loadingChannels}
              aria-label="Retry server connection"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#232734] bg-[#171A22] px-2.5 text-xs font-medium text-[#EEF0F4] transition-colors hover:bg-[#1E222D] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  connectionState === "reconnecting" || loadingChannels
                    ? "animate-spin text-[#F59E0B]"
                    : "text-[#8A93A6]"
                }`}
              />
              <span className="hidden sm:inline">Retry</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open server settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#232734] bg-[#171A22] px-2.5 text-xs font-medium text-[#EEF0F4] transition-colors hover:bg-[#1E222D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
            >
              <Settings className="h-3.5 w-3.5 text-[#8A93A6]" />
              <span className="hidden sm:inline">Settings</span>
            </button>
          </div>
        </header>
      )}

      {/* Main split workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          open={!isFullscreen && sidebarOpen}
          channels={filteredChannels}
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          activeChannelId={activeChannelId}
          onSelectChannel={(ch) => selectChannel(ch, true)}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          connectionState={connectionState}
          loadingChannels={loadingChannels}
          channelError={channelError}
          onRetry={() => void syncWithServer(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <VideoPlayer
          ref={playerRef}
          channel={activeChannel}
          volume={settings.volume}
          muted={settings.muted}
          onVolumeChange={handleVolumeChange}
          onToggleMute={handleToggleMute}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          onPrevChannel={() => stepChannel(-1)}
          onNextChannel={() => stepChannel(1)}
          hasChannels={channels.length > 0}
          connectionState={connectionState}
          serverBaseUrl={serverBaseUrl}
          onRetryServer={() => void syncWithServer(true)}
          osdMessage={osdMessage}
        />
      </div>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={updateSettings}
      />
    </div>
  );
}

export default App;
