import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import Hls from "hls.js";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Tv2,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { Channel, ConnectionState } from "../types";

export interface VideoPlayerHandle {
  togglePlayPause: () => void;
}

interface VideoPlayerProps {
  channel: Channel | null;
  volume: number;
  muted: boolean;
  onVolumeChange: (value: number) => void;
  onToggleMute: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onPrevChannel: () => void;
  onNextChannel: () => void;
  hasChannels: boolean;
  connectionState: ConnectionState;
  serverBaseUrl?: string;
  onRetryServer: () => void;
  osdMessage: string | null;
}

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(
  function VideoPlayer(
    {
      channel,
      volume,
      muted,
      onVolumeChange,
      onToggleMute,
      isFullscreen,
      onToggleFullscreen,
      onPrevChannel,
      onNextChannel,
      hasChannels,
      connectionState,
      onRetryServer,
      osdMessage,
    },
    ref,
  ) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const hlsRef = useRef<Hls | null>(null);
    const idleTimerRef = useRef<number | null>(null);

    const [isPlaying, setIsPlaying] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);
    const [streamError, setStreamError] = useState<string | null>(null);
    const [streamResolution, setStreamResolution] = useState<string | null>(null);
    const [reloadToken, setReloadToken] = useState(0);
    const [controlsVisible, setControlsVisible] = useState(true);

    useImperativeHandle(ref, () => ({
      togglePlayPause() {
        const video = videoRef.current;
        if (!video || !channel) return;
        if (video.paused) {
          void video.play().catch(() => {
            setStreamError("Playback was blocked. Click Play to resume.");
          });
        } else {
          video.pause();
        }
      },
    }));

    // Keep element volume/mute synchronized.
    useEffect(() => {
      const video = videoRef.current;
      if (!video) return;
      video.volume = volume;
      video.muted = muted;
    }, [volume, muted, channel?.id]);

    // Auto-hide controls in fullscreen after brief mouse inactivity.
    const revealControls = () => {
      setControlsVisible(true);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
      if (isFullscreen) {
        idleTimerRef.current = window.setTimeout(() => {
          setControlsVisible(false);
        }, 2800);
      }
    };

    useEffect(() => {
      if (!isFullscreen) {
        setControlsVisible(true);
        if (idleTimerRef.current !== null) {
          window.clearTimeout(idleTimerRef.current);
          idleTimerRef.current = null;
        }
      } else {
        revealControls();
      }
      return () => {
        if (idleTimerRef.current !== null) {
          window.clearTimeout(idleTimerRef.current);
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isFullscreen]);

    // Initialize HTML5 or HLS playback whenever channel or reloadToken changes.
    useEffect(() => {
      const video = videoRef.current;

      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }

      setStreamError(null);
      setStreamResolution(null);
      setIsPlaying(false);

      if (!video || !channel) {
        setIsBuffering(false);
        return;
      }

      setIsBuffering(true);
      const isHls =
        channel.streamType === "hls" ||
        channel.url.split("?")[0].toLowerCase().endsWith(".m3u8");

      const tryAutoPlay = () => {
        void video.play().catch(() => {
          // Autoplay may be restricted until user interacts.
          setIsBuffering(false);
        });
      };

      if (isHls && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
          backBufferLength: 30,
          maxBufferLength: 20,
          manifestLoadingTimeOut: 8000,
          levelLoadingTimeOut: 8000,
          fragLoadingTimeOut: 10000,
        });
        hlsRef.current = hls;

        let networkRetries = 0;

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setStreamError(null);
          tryAutoPlay();
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
          const level = hls.levels[data.level];
          if (level && level.height > 0) {
            setStreamResolution(`${level.height}p`);
          }
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;

          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 2) {
            networkRetries += 1;
            setStreamError(null);
            setIsBuffering(true);
            hls.startLoad();
            return;
          }

          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }

          setIsBuffering(false);
          setStreamError(
            "This channel is temporarily unavailable. Try reconnecting or pick another channel.",
          );
          hls.destroy();
          hlsRef.current = null;
        });

        hls.loadSource(channel.url);
        hls.attachMedia(video);
      } else {
        video.src = channel.url;
        video.load();
        tryAutoPlay();
      }

      return () => {
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }
        video.removeAttribute("src");
        video.load();
      };
    }, [channel?.id, channel?.url, channel?.streamType, reloadToken]);

    const handlePlayPause = () => {
      const video = videoRef.current;
      if (!video || !channel) return;
      if (video.paused) {
        void video.play().catch(() => {
          setStreamError("Click again to start playback.");
        });
      } else {
        video.pause();
      }
    };

    const handleReloadStream = () => {
      setStreamError(null);
      setReloadToken((n) => n + 1);
    };

    return (
      <main
        className={`relative flex flex-1 flex-col overflow-hidden bg-[#08090C] ${
          isFullscreen && !controlsVisible ? "cursor-none" : ""
        }`}
        onMouseMove={revealControls}
        onDoubleClick={() => {
          if (channel) onToggleFullscreen();
        }}
      >
        {/* Video element */}
        <div className="relative flex flex-1 items-center justify-center bg-[#08090C]">
          <video
            ref={videoRef}
            playsInline
            autoPlay
            onClick={handlePlayPause}
            onPlay={() => {
              setIsPlaying(true);
              setIsBuffering(false);
            }}
            onPause={() => setIsPlaying(false)}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => {
              setIsPlaying(true);
              setIsBuffering(false);
              setStreamError(null);
            }}
            onCanPlay={() => setIsBuffering(false)}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoHeight > 0) {
                setStreamResolution(`${v.videoHeight}p`);
              }
            }}
            onError={() => {
              if (!channel) return;
              setIsBuffering(false);
              setStreamError(
                "Could not decode or reach the media stream. Check that the channel is active on your server.",
              );
            }}
            className={`h-full w-full bg-[#08090C] object-contain ${
              channel ? "opacity-100" : "opacity-0"
            }`}
          />

          {/* Idle / Empty state */}
          {!channel && (
            <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0F1116] text-[#38BDF8] ring-1 ring-[#232734]">
                <Tv2 className="h-7 w-7" />
              </div>
              <h1 className="font-display text-xl font-semibold tracking-tight text-[#EEF0F4]">
                {connectionState === "offline"
                  ? "No signal"
                  : "Select a channel"}
              </h1>
              <p className="mt-2 max-w-md text-sm text-[#8A93A6]">
                {connectionState === "offline"
                  ? "Unable to reach your TV service right now. Check your network connection and retry."
                  : "Choose a channel from the guide or use ← / → to switch."}
              </p>
              {connectionState === "offline" && (
                <button
                  type="button"
                  onClick={onRetryServer}
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#38BDF8] px-4 py-2 text-sm font-semibold text-[#08090C] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
                >
                  <RefreshCw className="h-4 w-4" />
                  Retry connection
                </button>
              )}
            </div>
          )}

          {/* Transient OSD badge for channel zap / volume change */}
          {osdMessage && (
            <div
              role="status"
              aria-live="polite"
              className="osd-pop pointer-events-none absolute top-5 left-5 rounded-lg border border-[#232734] bg-[#0F1116]/90 px-3.5 py-2 font-mono text-xs font-medium text-[#EEF0F4] backdrop-blur-md"
            >
              {osdMessage}
            </div>
          )}

          {/* Buffering spinner */}
          {channel && isBuffering && !streamError && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#08090C]/40">
              <div className="flex items-center gap-2.5 rounded-xl border border-[#232734] bg-[#0F1116]/90 px-4 py-2.5 text-sm text-[#EEF0F4] backdrop-blur-md">
                <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
                <span>Buffering stream…</span>
              </div>
            </div>
          )}

          {/* Stream error overlay */}
          {channel && streamError && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#08090C]/85 px-6">
              <div className="max-w-md rounded-xl border border-[#232734] bg-[#0F1116] p-6 text-center shadow-2xl">
                <h2 className="font-display text-base font-semibold text-[#EEF0F4]">
                  Stream interrupted
                </h2>
                <p className="mt-1.5 text-sm text-[#8A93A6]">{streamError}</p>
                <div className="mt-4 flex items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleReloadStream}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#38BDF8] px-3.5 py-2 text-xs font-semibold text-[#08090C] transition-opacity hover:opacity-90"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reconnect stream
                  </button>
                  {hasChannels && (
                    <button
                      type="button"
                      onClick={onNextChannel}
                      className="rounded-lg border border-[#232734] bg-[#171A22] px-3.5 py-2 text-xs font-medium text-[#EEF0F4] transition-colors hover:bg-[#1E222D]"
                    >
                      Next channel
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom OSD control bar */}
        <div
          className={`flex items-center justify-between gap-4 border-t border-[#232734] bg-[#0F1116]/95 px-4 py-2.5 backdrop-blur-md transition-opacity duration-200 ${
            isFullscreen ? "absolute inset-x-0 bottom-0" : ""
          } ${controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"}`}
        >
          {/* Left: Transport + active channel telemetry */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={handlePlayPause}
              disabled={!channel}
              aria-label={isPlaying ? "Pause playback" : "Start playback"}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#171A22] text-[#EEF0F4] ring-1 ring-[#232734] transition-colors hover:bg-[#1E222D] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4 translate-x-[0.5px]" />
              )}
            </button>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={onPrevChannel}
                disabled={!hasChannels}
                aria-label="Previous channel"
                className="flex h-8 w-7 items-center justify-center rounded-md text-[#8A93A6] transition-colors hover:bg-[#171A22] hover:text-[#EEF0F4] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onNextChannel}
                disabled={!hasChannels}
                aria-label="Next channel"
                className="flex h-8 w-7 items-center justify-center rounded-md text-[#8A93A6] transition-colors hover:bg-[#171A22] hover:text-[#EEF0F4] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {channel ? (
              <div className="flex min-w-0 items-center gap-2.5 pl-1">
                <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[#38BDF8]">
                  {String(channel.number).padStart(3, "0")}
                </span>
                <span className="truncate text-sm font-medium text-[#EEF0F4]">
                  {channel.name}
                </span>
                <span className="hidden shrink-0 items-center gap-1 rounded bg-[#22C55E]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[#22C55E] uppercase sm:inline-flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                  Live
                </span>
                {streamResolution && (
                  <span className="hidden shrink-0 rounded bg-[#171A22] px-1.5 py-0.5 font-mono text-[10px] text-[#8A93A6] ring-1 ring-[#232734] md:inline-block">
                    {streamResolution}
                  </span>
                )}
              </div>
            ) : (
              <span className="truncate text-xs text-[#8A93A6]">No channel active</span>
            )}
          </div>

          {/* Right: Volume + Fullscreen */}
          <div className="flex shrink-0 items-center gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted || volume === 0 ? "Unmute audio" : "Mute audio"}
                className="flex h-8 w-8 items-center justify-center rounded-md text-[#8A93A6] transition-colors hover:bg-[#171A22] hover:text-[#EEF0F4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4 text-[#EF4444]" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : Math.round(volume * 100)}
                onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
                aria-label="Volume"
                className="xtv-range w-20 sm:w-24"
              />
              <span className="w-8 text-right font-mono text-[11px] tabular-nums text-[#8A93A6]">
                {muted ? "0%" : `${Math.round(volume * 100)}%`}
              </span>
            </div>

            <div className="h-5 w-px bg-[#232734]" />

            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#171A22] text-[#EEF0F4] ring-1 ring-[#232734] transition-colors hover:bg-[#1E222D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </main>
    );
  },
);
