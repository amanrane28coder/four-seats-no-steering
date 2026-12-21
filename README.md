# Four Seats: No Steering

Team: Aman Avinash Rane (solo) · Track: exposure · Dark Factory
Hackathon (Starfield × BAND)

A reusable four-seat factory: sequencing, implementation, independent spec audit, integration. It completed all four Exposure stages; mandates, usage and stage folders are in the repo; room log
(room.json) is added from the Band console download before submission.

## How to read this repo
- `FACTORY.md` — seats, design choices, costs, failure handling (start here)
- `mandates/` — one generic mandate per seat, named after the seat;
  each starts with its exact `Harness:` and `Model:` lines
- `room.json` — full BAND room session download, unchanged
- `usage.json` — model tokens (`python -m harness usage`)
- `stage-1/` … `stage-4/` — one complete, buildable service per
  finished stage; each has its own `Dockerfile`, `RUN.md`, and source.
  Later folders extend earlier ones; earlier folders are frozen as
  verified. Only finished stages are included.

## Result
- Stage reached: 4. In-room Checker shipped checks: stage 1 8/8
  (rev b21fba5ec4205821402f4f6e016efdc0b694dde4), stage 2 12/12
  (e27b4cba4a182c7c78ce9733d25133e2915c6c4f), stage 3 6/6
  (33665d7d28092ace0aabe123aa9a0bbf297487fc), stage 4 6/6
  (0052b6923e5cf3f55c546a12bef42082667f6ed7). Docker build + /health
  verified in-room each stage.
- Final check: `python -m harness run --track exposure --all --mode
  isolated` completed Dec 21, 2026 19:50 IST — claimed stage 4,
  every stage folder claimed with share 1.0 (stage-4 report:
  stages 1–4 pass, highest_contiguous 4, claimed_stage "4").
- Dispatch 11:30 IST Dec 21, 2026; Coordinator reported all four
  stages complete 13:19 IST (~1h49m).

## Run a stage
Follow that folder's `RUN.md`. Judges build the `Dockerfile` and talk
HTTP only; runtime needs no outbound network.

## Reused work
None beyond Node.js standard library (stage services) and the
challenge harness (checks only, not shipped).
