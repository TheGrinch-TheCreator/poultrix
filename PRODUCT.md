# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Farm owner** (primary). Runs the broiler house day to day and checks it remotely, mostly on a phone and often over mobile data. Only the owner can switch automatic feeding, start a batch, change stage standards, and restart or power off the Pi.
- **A few approved accounts.** Team members or farm helpers whose email is on the allowlist. They watch the farm and see the same data, without the owner-only controls.

The job: see at a glance that the flock is fine (climate, feed, stage, camera), notice what needs attention (alerts), and act when needed (Feed now, batch setup, settings).

## Product Purpose

Poultrix is an automated controller for a small broiler (meat chicken) house in the Philippines (Asia/Manila). It controls the climate (heater, fans, LED light) from stage targets, dispenses feed on a schedule from two compartments through servo gates, weighs the hopper and trough, and confirms the flock's growth stage with a camera and an AI classifier. The web app shows all of this remotely and gives the owner the controls.

It is a BSCpE capstone/thesis that runs a real flock (currently 7 birds). Success means a reliable working system the panel can evaluate and the farm can actually use.

## Positioning

One small, owner-run system that ties climate, feeding and AI stage confirmation to the batch day and the PCARRD-DOST Philippine standards, running on a Raspberry Pi and Arduino in the house itself, reachable from anywhere through an authenticated gateway.

## Operating Context

- Mostly phone use, sometimes PC; mobile data is common, so the page must load and refresh cheaply.
- Live data refreshes every 5 s from one shared snapshot. The Cloudflare Workers free plan limits requests (100k/day), so there are no fast polls.
- A batch runs about a month: Starter, then Grower (AI may confirm from day 11), then Finisher (from day 25). The AI checks once a day at 10:00.
- A separate maintenance site (not this app) handles relay, gate and sensor tests, calibration and simulation. The main app never shows maintenance labels or simulated readings as such.

## Capabilities and Constraints

- Pages: dashboard, environment, feeding, flock, AI growth stage, alerts, history, hardware, cycle, settings, profile, farm setup, login.
- Terms: stages are STARTER / GROWER / FINISHER in the backend, shown as Starter / Grower / Finisher. Trough weight in whole grams, hopper in kg.
- Stage standards: PCARRD (Broiler Production Committee, 2006) by default, or the owner's custom set.
- An AI detection is shown only when it agrees with the confirmed stage, otherwise "—". The AI Growth Stage page always shows the latest result and its vote.
- Never present demo or simulated values as live sensor readings. Never invent or alter camera AI results.
- The UI is minimalist and responsive and should stay that way.

## Brand Commitments

- Name: **Poultrix**. Icon at `public/poultrix-icon.svg` (plus `favicon.png`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`).
- UI language: English.

## Evidence on Hand

- Real live data from the Pi (snapshot, feeding sessions, AI checks, history).
- Reference standards: `documents/POULTRIX_Philippine_Standards.txt` (PCARRD-DOST); `documents/POULTRIX_Configuration_Report.md`.
- Specs: `SPEC-stage-schedule.md`, `SPEC-auto-feeding.md`, `SPEC-system-power.md`, `SPEC-remote-access.md`, `SPEC-always-live.md`.
- No testimonials, customers or benchmarks exist; don't invent them.

## Product Principles

1. **Truth over polish.** Show what the hardware and AI actually report; a gap is "—", never a made-up value.
2. **Calm at a glance.** The owner should know in seconds whether the flock is fine, and see clearly when it isn't.
3. **The owner stays in control.** Automation runs by itself, but every owner action is clear, deliberate and confirmed where it matters.
4. **Light on the wire.** Cheap to load and refresh on mobile data and within the request budget.
5. **Grounded in the standards.** Targets and stages follow PCARRD-DOST (or the owner's custom set), and the app says which one is in use.
