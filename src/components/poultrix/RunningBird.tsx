// Growth Cycle: the flock's bird (by confirmed stage) runs along the stage bar
// to today's batch day (once per session), then stays there pecking at the ground, looking
// around and blinking. Decorative: the day and stage
// are also given as text, so the drawing is hidden from screen readers.
import { useEffect, useState, type CSSProperties } from "react";

type BirdStage = "Starter" | "Grower" | "Finisher";
type Phase = "run" | "slowing" | "idle";

/** The run plays once per browser session; later visits start with the bird
 *  already at today's day. */
const RAN_KEY = "poultrix.birdRan";

/** Rendered width per stage: a small chick, a young bird, a full-grown broiler. */
const WIDTH: Record<BirdStage, number> = { Starter: 30, Grower: 40, Finisher: 52 };
/** Hip (in drawing units): the body tips forward about it to peck. */
const HIP: Record<BirdStage, string> = {
  Starter: "22px 31px",
  Grower: "21px 30px",
  Finisher: "21px 31px",
};

const legProps = {
  stroke: "var(--bird-beak)",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  fill: "none",
};

/** Two legs that swing about the hip (hipX, hipY) down to the ground at y = 40. */
function Legs({ hipX, hipY }: { hipX: number; hipY: number }) {
  const origin = { transformOrigin: `${hipX}px ${hipY}px` };
  const leg = (x: number) => `M${hipX} ${hipY}L${x} 39.2M${x - 1.2} 39.2L${x + 3} 39.2`;
  // The far leg stands a step behind the near one.
  return (
    <>
      <path className="bird-leg-b" d={leg(hipX - 2.6)} {...legProps} opacity={0.7} style={origin} />
      <path className="bird-leg-a" d={leg(hipX + 0.6)} {...legProps} style={origin} />
    </>
  );
}

function Chick() {
  return (
    <>
      <Legs hipX={22} hipY={31} />
      <g className="bird-body">
        {/* tail fluff */}
        <path d="M10.5 22.5l-3-2.5 1 4.5z" fill="var(--bird-chick-shade)" />
        <ellipse cx="20.5" cy="25" rx="11" ry="8.5" fill="var(--bird-chick)" />
        <ellipse
          cx="18.5"
          cy="25.5"
          rx="6"
          ry="3.8"
          fill="var(--bird-chick-shade)"
          transform="rotate(-12 18.5 25.5)"
        />
        <g className="bird-head" style={{ transformOrigin: "27px 21px" }}>
          <circle cx="30" cy="15.5" r="7" fill="var(--bird-chick)" />
          {/* head fluff */}
          <path
            d="M28.5 8.8q1-2.2 2.4-.4q.9-1.6 1.9.6"
            stroke="var(--bird-chick-shade)"
            strokeWidth="1"
            fill="none"
            strokeLinecap="round"
          />
          <path d="M36.6 14.2l4.4 1.6-4.4 1.8z" fill="var(--bird-beak)" />
          <circle className="bird-eye" cx="32.4" cy="14" r="1.2" fill="var(--bird-eye)" />
        </g>
      </g>
    </>
  );
}

function Grower() {
  return (
    <>
      <Legs hipX={21} hipY={30} />
      <g className="bird-body">
        {/* short young tail */}
        <path
          d="M8.5 21q-3-6-.5-10 3 4 6 7.5z"
          fill="var(--bird-feather)"
          stroke="var(--bird-feather-shade)"
          strokeWidth=".9"
          strokeLinejoin="round"
        />
        <path
          d="M8 21.5q2 9 12 9.5 9 .5 13-6 3-5 1-11l-6 .5q-2 4-8 4.5-7 .5-12 2.5z"
          fill="var(--bird-feather)"
          stroke="var(--bird-feather-shade)"
          strokeWidth=".9"
          strokeLinejoin="round"
        />
        <path d="M14 22.5q6-3 12 .5-5 4.5-12-.5z" fill="var(--bird-feather-shade)" opacity=".7" />
        <g className="bird-head" style={{ transformOrigin: "29.5px 17px" }}>
          <circle
            cx="32"
            cy="11.5"
            r="5.6"
            fill="var(--bird-feather)"
            stroke="var(--bird-feather-shade)"
            strokeWidth=".9"
          />
          {/* small comb, just coming in */}
          <path d="M30 6.6q.6-2 1.6-.6q.8-1.8 1.8 0q.9-1.2 1.4.9" fill="var(--bird-comb)" />
          <path d="M37.3 10.6l4 1.3-4 1.4z" fill="var(--bird-beak)" />
          <circle className="bird-eye" cx="34" cy="10.6" r="1.05" fill="var(--bird-eye)" />
        </g>
      </g>
    </>
  );
}

function Finisher() {
  return (
    <>
      <Legs hipX={21} hipY={31} />
      <g className="bird-body">
        {/* full tail plume */}
        <path
          d="M12.5 21C6.5 20.5 3.8 15.6 5.4 9.6c2.2-.2 3.8 1.3 5 3.6C11 9.8 13 8 15.4 8.4c.8 4.2-.2 9-2.9 12.6z"
          fill="var(--bird-feather)"
          stroke="var(--bird-feather-shade)"
          strokeWidth=".8"
          strokeLinejoin="round"
        />
        {/* heavy, deep breast */}
        <path
          d="M7.5 20.5q0 11.5 13 12 11.5.5 14.5-7.5 2.5-6.5-.5-12.5l-5.5 1q-2.5 4-9.5 4.5-8 .5-12 2.5z"
          fill="var(--bird-feather)"
          stroke="var(--bird-feather-shade)"
          strokeWidth=".8"
          strokeLinejoin="round"
        />
        <path
          d="M13.5 21.5q7.5-3.5 14 .5-6 6-14-.5z"
          fill="var(--bird-feather-shade)"
          opacity=".7"
        />
        <g className="bird-head" style={{ transformOrigin: "30px 16px" }}>
          <circle
            cx="32.5"
            cy="10.8"
            r="5.2"
            fill="var(--bird-feather)"
            stroke="var(--bird-feather-shade)"
            strokeWidth=".8"
          />
          {/* full comb and wattle */}
          <path
            d="M28.6 7q.2-3.2 2-1.6.6-3 2.4-.8 1.2-2.6 2.6 0 1.6-1 1.6 1.6z"
            fill="var(--bird-comb)"
          />
          <path d="M36.2 13.6q.4 3.2-1.2 3.6-1.4-.6-.6-3.4z" fill="var(--bird-comb)" />
          <path d="M37.4 10l4.2 1.4-4.2 1.5z" fill="var(--bird-beak)" />
          <circle className="bird-eye" cx="34.4" cy="9.9" r="1" fill="var(--bird-eye)" />
        </g>
      </g>
    </>
  );
}

/**
 * The bird for the confirmed stage, running from the start of the bar to
 * `pct` (today's batch day, 0–100 % of the bar), then idling there.
 */
export function RunningBird({ stage, pct }: { stage: BirdStage; pct: number }) {
  // null until mounted: the server can't know whether this session saw the run.
  const [phase, setPhase] = useState<Phase | null>(null);
  const width = WIDTH[stage];
  // About 4 s of running (a little less for a very short run), so the run
  // can be watched before the bird arrives.
  const time = 2.5 + (pct / 100) * 1.5;

  useEffect(() => {
    let ran = false;
    try {
      ran = sessionStorage.getItem(RAN_KEY) === "1";
      sessionStorage.setItem(RAN_KEY, "1");
    } catch {
      /* storage unavailable: just run */
    }
    setPhase(ran ? "idle" : "run");
  }, []);

  // The travel slows over its last stretch, so the legs slow too (no sliding feet).
  useEffect(() => {
    if (phase !== "run") return;
    const timer = window.setTimeout(() => setPhase("slowing"), time * 780);
    return () => window.clearTimeout(timer);
  }, [phase, time]);

  if (phase === null) return null;
  const moving = phase !== "idle";
  return (
    <div
      className="pointer-events-none absolute inset-0"
      aria-hidden="true"
      style={{ "--bird-to": `${pct}%`, "--bird-time": `${time}s` } as CSSProperties}
    >
      <div
        className={`bird-travel ${moving ? "" : "is-done"}`}
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget) setPhase("idle");
        }}
      >
        <svg
          viewBox="0 0 44 40"
          width={width}
          height={(width * 40) / 44}
          className={`absolute bottom-0 left-full -translate-x-1/2 overflow-visible ${moving ? "bird-running" : "bird-idle"} ${phase === "slowing" ? "bird-slowing" : ""}`}
          style={{ "--bird-hip": HIP[stage] } as CSSProperties}
        >
          {stage === "Starter" ? <Chick /> : stage === "Grower" ? <Grower /> : <Finisher />}
        </svg>
      </div>
    </div>
  );
}
