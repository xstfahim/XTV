import { useMemo, useState } from "react";
import { Radio, RefreshCw, Search, Settings, Tv, WifiOff } from "lucide-react";
import type { Channel, ConnectionState } from "../types";

interface SidebarProps {
  open: boolean;
  channels: Channel[];
  categories: string[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  activeChannelId: string | null;
  onSelectChannel: (channel: Channel) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  connectionState: ConnectionState;
  loadingChannels: boolean;
  channelError: string | null;
  onRetry: () => void;
  onOpenSettings: () => void;
}

function ChannelLogo({ name, logo }: { name: string; logo: string | null }) {
  const [failed, setFailed] = useState(false);

  const initials = useMemo(() => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "TV";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }, [name]);

  if (logo && !failed) {
    return (
      <img
        src={logo}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-8 w-8 shrink-0 rounded-md bg-[#08090C] object-contain p-0.5 ring-1 ring-[#232734]"
      />
    );
  }

  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#08090C] font-mono text-[10px] font-semibold tracking-wider text-[#8A93A6] ring-1 ring-[#232734]">
      {initials}
    </div>
  );
}

export function Sidebar({
  open,
  channels,
  categories,
  selectedCategory,
  onSelectCategory,
  activeChannelId,
  onSelectChannel,
  searchQuery,
  onSearchChange,
  connectionState,
  loadingChannels,
  channelError: _channelError,
  onRetry,
  onOpenSettings,
}: SidebarProps) {
  if (!open) return null;

  return (
    <aside
      aria-label="Channel guide"
      className="flex h-full w-72 shrink-0 flex-col border-r border-[#232734] bg-[#0F1116] md:w-80"
    >
      {/* Search input */}
      <div className="border-b border-[#232734] p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8A93A6]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter channels…"
            aria-label="Filter channels"
            className="w-full rounded-lg border border-[#232734] bg-[#171A22] py-1.5 pr-3 pl-8 text-sm text-[#EEF0F4] placeholder-[#8A93A6]/70 transition-colors focus:border-[#38BDF8] focus:outline-none"
          />
        </div>

        {/* Category chips */}
        {categories.length > 1 && (
          <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5">
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onSelectCategory(cat)}
                  className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8] ${
                    active
                      ? "bg-[#38BDF8]/15 text-[#38BDF8] ring-1 ring-[#38BDF8]/40"
                      : "bg-[#171A22] text-[#8A93A6] hover:bg-[#1E222D] hover:text-[#EEF0F4]"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Channel count subheader */}
      <div className="flex items-center justify-between px-3.5 py-2 text-[11px] font-medium tracking-wider text-[#8A93A6] uppercase">
        <span>{selectedCategory} Channels</span>
        <span className="font-mono tabular-nums">{channels.length}</span>
      </div>

      {/* Channel list */}
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {loadingChannels && channels.length === 0 ? (
          <div className="space-y-2 p-1.5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 rounded-lg bg-[#171A22]/60 px-2.5 py-2.5"
              >
                <div className="h-3 w-7 animate-pulse rounded bg-[#232734]" />
                <div className="h-8 w-8 animate-pulse rounded-md bg-[#232734]" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-3/4 animate-pulse rounded bg-[#232734]" />
                  <div className="h-2.5 w-1/3 animate-pulse rounded bg-[#232734]" />
                </div>
              </div>
            ))}
          </div>
        ) : channels.length > 0 ? (
          <ul className="space-y-1" role="listbox" aria-label="Available channels">
            {channels.map((channel) => {
              const isActive = channel.id === activeChannelId;
              return (
                <li key={channel.id} role="option" aria-selected={isActive}>
                  <button
                    type="button"
                    onClick={() => onSelectChannel(channel)}
                    className={`group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#38BDF8] ${
                      isActive
                        ? "bg-[#38BDF8]/12 text-[#EEF0F4] ring-1 ring-[#38BDF8]/40"
                        : "text-[#EEF0F4]/90 hover:bg-[#171A22]"
                    }`}
                  >
                    <span
                      className={`w-7 shrink-0 font-mono text-xs tabular-nums ${
                        isActive ? "font-semibold text-[#38BDF8]" : "text-[#8A93A6]"
                      }`}
                    >
                      {String(channel.number).padStart(3, "0")}
                    </span>

                    <ChannelLogo name={channel.name} logo={channel.logo} />

                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium leading-tight">
                        {channel.name}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[#8A93A6]">
                        {channel.category}
                      </div>
                    </div>

                    {isActive && (
                      <Radio className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mx-1.5 mt-4 rounded-xl border border-[#232734] bg-[#171A22]/70 p-4 text-center">
            <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#08090C] text-[#8A93A6] ring-1 ring-[#232734]">
              {connectionState === "offline" ? (
                <WifiOff className="h-4 w-4 text-[#EF4444]" />
              ) : (
                <Tv className="h-4 w-4" />
              )}
            </div>
            <p className="text-sm font-medium text-[#EEF0F4]">
              {searchQuery.trim()
                ? "No matching channels"
                : connectionState === "offline"
                  ? "Service unavailable"
                  : "No channels available"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#8A93A6]">
              {searchQuery.trim()
                ? "Try a different name or category."
                : "Please check your network connection and try again."}
            </p>
            {!searchQuery.trim() && (
              <div className="mt-3.5 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#38BDF8] px-3 py-1.5 text-xs font-semibold text-[#08090C] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#232734] bg-[#0F1116] px-3 py-1.5 text-xs font-medium text-[#EEF0F4] transition-colors hover:bg-[#1E222D]"
                >
                  <Settings className="h-3 w-3" />
                  Settings
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Keyboard cheat-sheet footer */}
      <div className="border-t border-[#232734] px-3 py-2 text-[11px] text-[#8A93A6]">
        <div className="flex flex-wrap items-center justify-between gap-y-1">
          <span>
            <kbd className="rounded bg-[#171A22] px-1 py-0.5 font-mono text-[10px] text-[#EEF0F4] ring-1 ring-[#232734]">
              ←→
            </kbd>{" "}
            Channel
          </span>
          <span>
            <kbd className="rounded bg-[#171A22] px-1 py-0.5 font-mono text-[10px] text-[#EEF0F4] ring-1 ring-[#232734]">
              ↑↓
            </kbd>{" "}
            Vol
          </span>
          <span>
            <kbd className="rounded bg-[#171A22] px-1 py-0.5 font-mono text-[10px] text-[#EEF0F4] ring-1 ring-[#232734]">
              Space
            </kbd>{" "}
            Play
          </span>
          <span>
            <kbd className="rounded bg-[#171A22] px-1 py-0.5 font-mono text-[10px] text-[#EEF0F4] ring-1 ring-[#232734]">
              F
            </kbd>{" "}
            Full
          </span>
        </div>
      </div>
    </aside>
  );
}
