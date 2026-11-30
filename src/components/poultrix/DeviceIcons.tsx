// Device icons for the fans, heater and light (Dashboard Devices card and the
// Climate page): plain icons when off or unknown, a loop while the device is
// on (keyframes in styles.css; still under reduced motion). Decorative: the
// state is always also given as text.
import { Fan, Flame, Lightbulb } from "lucide-react";

/** Fan icon: spins while any fan is on. */
export function FanIcon({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={`inline-flex ${on ? "device-spin" : ""}`}>
      <Fan className="h-5 w-5" />
    </span>
  );
}

/** Heater icon: the same outline flame as when off, flickering like a real
 *  fire when on (the flame stretches and leans from its base, a small inner
 *  flame flickers faster, a spark rises off the tip). */
export function FireIcon({ on }: { on: boolean }) {
  if (!on) return <Flame className="h-5 w-5" />;
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 overflow-visible"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        className="fire-outer"
        d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"
      />
      <path
        className="fire-inner"
        strokeWidth={1.5}
        d="M12 18.5a1.8 1.8 0 0 1-1.8-1.8c0-1.2.9-1.9 1.8-3.2.9 1.3 1.8 2 1.8 3.2a1.8 1.8 0 0 1-1.8 1.8z"
      />
      <circle className="fire-spark" cx="16" cy="4" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

// Rays above and beside the bulb: straight up, the two diagonals, the two sides.
const RAY_ANGLES = [0, -45, 45, -90, 90];
/** Light icon: the plain bulb when off; rays travel out from it when on. */
export function BulbIcon({ on }: { on: boolean }) {
  if (!on) return <Lightbulb className="h-5 w-5" />;
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 overflow-visible"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6" />
      <path d="M10 22h4" />
      {RAY_ANGLES.map((angle, i) => (
        <g key={angle} transform={`rotate(${angle} 12 8)`}>
          <line
            className="light-ray"
            x1="12"
            y1="-0.5"
            x2="12"
            y2="-2.5"
            strokeWidth={1.75}
            style={{ animationDelay: `${i * 0.18}s` }}
          />
        </g>
      ))}
    </svg>
  );
}
