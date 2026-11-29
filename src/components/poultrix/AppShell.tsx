import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  LayoutDashboard,
  Bird,
  Wheat,
  Thermometer,
  ScanEye,
  Bell,
  Cpu,
  CalendarRange,
  LineChart,
  Settings,
  UserRound,
  Wifi,
  LayoutGrid,
} from "lucide-react";
import { getMyFarm, type PoultrixFarm } from "@/lib/farm-store";
import poultrixLogo from "@/assets/poultrix-logo.png";
import { useLiveAlerts } from "@/lib/live-alerts";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useProfile } from "@/hooks/use-profile";
import { stageName, useHardware, type Hardware } from "@/lib/live-hardware";
import { usePiSnapshot } from "@/lib/pi-snapshot";
import { StandardsOnboarding } from "@/components/poultrix/StandardsOnboarding";

type SystemLink = { label: string; title: string; dot: string };

/** Pi reachable + Arduino connected + Arduino sees the Pi heartbeat = Online. */
function systemLink(
  hardware: Hardware | null,
  error: string | null,
  code: string | null,
): SystemLink {
  if (!hardware) {
    if (code === "NOT_APPROVED")
      return {
        label: "Not approved",
        title: "This account isn't approved for Poultrix",
        dot: "bg-warn",
      };
    if (code === "AUTH_REQUIRED" || code === "SESSION_INVALID")
      return { label: "Signed out", title: "Sign in again to see live data", dot: "bg-warn" };
    return error
      ? { label: "Pi offline", title: `Raspberry Pi unreachable (${error})`, dot: "bg-danger" }
      : { label: "Checking…", title: "Contacting the Raspberry Pi", dot: "bg-muted-foreground" };
  }
  if (hardware.connected !== true || hardware.arduinoOnline === false) {
    return {
      label: "Arduino offline",
      title: "Pi reachable; Arduino not connected",
      dot: "bg-danger",
    };
  }
  if (hardware.piSeenByArduino === false) {
    return {
      label: "Connecting…",
      title: "Arduino connected; waiting for it to see the Pi heartbeat",
      dot: "bg-warn",
    };
  }
  return { label: "Online", title: "Pi and Arduino connected; automatic control", dot: "bg-ok" };
}

/** Clock time of the last snapshot, or "—" when there is none. */
function snapshotTime(at: string | number | null | undefined): string {
  if (at == null) return "—";
  const when = new Date(at);
  return Number.isNaN(when.getTime())
    ? "—"
    : when.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/flock", label: "Flock", icon: Bird },
  { to: "/feeding", label: "Feeding", icon: Wheat },
  { to: "/environment", label: "Environment", icon: Thermometer },
  { to: "/ai-stage", label: "AI Growth Stage", icon: ScanEye },
  { to: "/alerts", label: "Alerts", icon: Bell },
  { to: "/hardware", label: "System Status", icon: Cpu },
  { to: "/cycle", label: "Growth Cycle", icon: CalendarRange },
  { to: "/history", label: "History", icon: LineChart },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

const MOBILE = [
  { to: "/", label: "Home", icon: LayoutDashboard },
  { to: "/feeding", label: "Feed", icon: Wheat },
  { to: "/environment", label: "Climate", icon: Thermometer },
  { to: "/ai-stage", label: "AI Stage", icon: ScanEye },
  { to: "/more", label: "More", icon: LayoutGrid },
] as const;

function Logo() {
  return (
    <img
      src={poultrixLogo}
      alt="Poultrix — Smart Feeding & Climate Control"
      width={1489}
      height={490}
      draggable={false}
      className="w-full select-none"
    />
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { count: active } = useLiveAlerts();
  const { profile, avatarUrl } = useProfile();
  // Read-only status: Poultrix is always automatic, there is no mode to switch.
  const { data: hardware, error: hardwareError, errorCode } = useHardware();
  // Header context from the shared snapshot: batch day (Pi schedule), the
  // confirmed stage (Arduino) and when the Pi produced this snapshot.
  const { snapshot, updatedAt } = usePiSnapshot();
  const batchDay = snapshot?.ai?.schedule?.batchDay;
  const confirmedStage = stageName(hardware?.stage);
  const lastUpdate = snapshotTime(snapshot ? (snapshot.generatedAt ?? updatedAt) : null);
  const link = systemLink(hardware, hardwareError, errorCode);
  const [savedFarm, setSavedFarm] = useState<PoultrixFarm | null>(null);
  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      getMyFarm()
        .then((f) => {
          if (mounted) setSavedFarm(f);
        })
        .catch(console.error);
    };
    refresh();
    window.addEventListener("poultrix:farm-updated", refresh);
    return () => {
      mounted = false;
      window.removeEventListener("poultrix:farm-updated", refresh);
    };
  }, []);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="sticky top-0 hidden h-screen flex-col bg-sidebar p-5 text-sidebar-foreground lg:flex">
        <Logo />
        <nav className="mt-8 flex flex-1 flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon }) => {
            const on = to === "/" ? path === "/" : path.startsWith(to);
            return (
              <Link
                key={to}
                to={to}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-[background-color,opacity] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring ${
                  on
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "opacity-80 hover:bg-sidebar-accent/60 hover:opacity-100"
                }`}
              >
                <Icon className={`h-[18px] w-[18px] ${on ? "text-sidebar-primary" : ""}`} />
                <span className="flex-1">{label}</span>
                {to === "/alerts" && active > 0 && (
                  <span className="rounded-full bg-sidebar-primary px-2 text-xs font-bold text-sidebar-primary-foreground">
                    {active}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <Link
          to="/profile"
          className="mt-4 flex items-center gap-3 rounded-lg border border-sidebar-border p-3 transition-colors hover:bg-sidebar-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <Avatar className="h-9 w-9 bg-sidebar-accent">
            {avatarUrl && (
              <AvatarImage
                src={avatarUrl}
                alt={profile?.full_name || "Profile photo"}
                className="object-cover"
              />
            )}
            <AvatarFallback className="bg-sidebar-accent">
              <UserRound className="h-4 w-4" />
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 text-sm">
            <div className="truncate font-semibold">{profile?.full_name || "My profile"}</div>
            <div className="truncate text-xs opacity-70">
              {savedFarm?.location ?? "Farm location unavailable"}
            </div>
          </div>
        </Link>
      </aside>

      <div className="min-w-0 pb-24 lg:pb-0">
        <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <div className="truncate font-semibold">{savedFarm?.name ?? "Poultrix"}</div>
              <div className="truncate text-xs text-muted-foreground">
                {typeof batchDay === "number" ? `Day ${batchDay}` : "Day —"} ·{" "}
                {confirmedStage ? `${confirmedStage} (AI)` : "—"}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                to="/alerts"
                aria-label={`${active} active alert${active === 1 ? "" : "s"}`}
                title="Alerts"
                className={`relative grid h-10 w-10 place-items-center rounded-full border bg-card transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${path.startsWith("/alerts") ? "text-primary" : "text-foreground"}`}
              >
                <Bell className={`h-5 w-5 ${active > 0 ? "bell-ring" : ""}`} />
                {active > 0 && (
                  <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold tabular-nums text-destructive-foreground">
                    {active}
                  </span>
                )}
              </Link>
              <div
                role="status"
                aria-live="polite"
                aria-label={`System status: ${link.label}`}
                title={link.title}
                className="flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs font-medium"
              >
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${link.dot}`} />
                <span>{link.label}</span>
                <Wifi className="hidden h-3.5 w-3.5 text-muted-foreground sm:block" />
                <span className="hidden text-muted-foreground sm:inline">
                  · updated {lastUpdate}
                </span>
              </div>
            </div>
          </div>
        </header>
        {errorCode === "NOT_APPROVED" && (
          <div
            role="alert"
            className="border-b border-warn/30 bg-warn-soft px-4 py-2 text-center text-sm text-foreground"
          >
            Account not approved. Ask the farm owner to add your email before you can see live data
            or control hardware.
          </div>
        )}
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
        <StandardsOnboarding />
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card lg:hidden">
        {MOBILE.map(({ to, label, icon: Icon }) => {
          const on = to === "/" ? path === "/" : path.startsWith(to);
          return (
            <Link
              key={to}
              to={to}
              className={`relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${on ? "text-primary" : "text-muted-foreground"}`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export { NAV };
