# FACTORY — four-seat checked factory (human-written)

Could another team stand this up from this file plus `mandates/`?
That is the test this document is written to pass.

## Seats
| Seat | Harness | Model | Effort | Provider | Owns |
|---|---|---|---|---|---|
| coordinator | Codex | gpt-6-luna | high | OpenAI | sequencing, complete-spec handoffs, final report; no code |
| builder | Codex | gpt-6-luna | high | OpenAI | primary implementation slices |
| checker | Codex | gpt-6-luna | medium | OpenAI | independent verification; no implementation edits |
| integrator | Codex | gpt-6-luna | high | OpenAI | second implementer + integration/packaging seams |

Mandates: `mandates/<seat>.md`, one per seat, named as in the room log.
Standing instructions outside the room (global CLAUDE.md/AGENTS.md,
loaded skills): none beyond each seat's mandate instructions.

## Design choices and reasons
- **Separate checker that never fixes.** Independence is the point:
  the seat that wrote code cannot mark it done. Checker rebuilds from
  clean state following only written instructions, runs supplied
  checks, then audits the spec for uncovered requirements — shipped
  checks are 3–9% of each suite, so green checks are a wiring aid,
  never proof.
- **Complete-spec handoffs.** Every assignment is a direct @handle
  message carrying the full requirements, owned files, acceptance
  criteria, dependencies, and evidence required back (files changed,
  full committed revision, commands run, results, known gaps).
  Receiver acknowledges by reply, restating scope, before starting.
- **Coordinator writes no code.** Sequencing and handoff completeness
  are a full job; a coordinator that becomes a fourth implementer
  leaves nobody owning order, ledger, or the final report.
- **Integrator owns the seams.** Second implementer plus integration:
  combining slices, clean-build assembly, proving earlier requirements
  still hold. In the submitted run Integrator packaged/verified each stage
  (Docker build + /health 200) and caught the empty-workspace defect
  below — not idle.
- **Stage discipline.** Later spec never opened before the current
  stage is final; finished stage folders frozen; copy-forward.
- **Models/harnesses:** all four seats Codex / gpt-6-luna (the model
  access available; Checker at medium effort, others high). Same-model
  checking is weaker than cross-family; independence came from role
  separation and evidence rules, and it still caught defects (below).
- **Autonomy:** after dispatch, seats never ask the human; ambiguity
  is resolved inside the band from the spec, decision + reason posted
  in the room. Submitted run: single dispatch 11:30 IST Dec 21, 2026, all four
  stages complete by 13:19 IST. The dispatch was the only human
  message in the room (verified in the room log).

## What we tried that failed
- Toy run, Dec 18: all 4 toy stages passed Checker-run combined
  harness (highest contiguous stage 4, revision 88c8df4f), but Docker
  build was unverified — Docker Hub 401 fetching python:3.12-alpine.
  Resolved in submitted run Dec 21: Integrator verified Docker
  build + /health 200 at every stage (node:22-alpine base).
- Submitted run, stage 1: Integrator's assigned workspace was empty
  (only .jam-workspace.json, no repo/Dockerfile). It blocked its task
  instead of improvising; Coordinator corrected the output path and
  the stage proceeded to Checker PASS 8/8 (rev b21fba5e).

## How the factory catches and recovers from bad work
- Submitted run: Integrator caught an empty assigned workspace
  (only .jam-workspace.json) at stage 1, blocked task #4 with that
  evidence; Coordinator corrected the output path in-room; stage 1
  then passed Checker 8/8 at rev b21fba5e, Docker/health verified.
- Rejection goes to the original implementer with failing evidence;
  fix returns through the room; re-check includes regressions.
- Three failed attempts on one failure = stop, re-read requirement,
  reassign / split / cut scope. Never repeat an identical attempt.
- Untrusted work is quarantined: revert to last verified revision
  with a new commit; history is never rewritten to hide it.

## Measured time and spend
| Run | Stage reached | Wall time (first→last seat msg) | Tokens | Spend |
|---|---|---|---|---|
| toy | 4 (toy track) | Dec 18 evening | not recorded separately | $0.35 session cost visible in room (Dec 18) |
| practice | none — toy was the practice run | — | — | — |
| submitted | 4 (8/8, 12/12, 6/6, 6/6) | ~1h49m dispatch→complete (11:30→13:19 IST) | gpt-6-luna: 1,438,004 input / 70,064,832 cache-read / 298,382 output tokens, 4 sessions (usage.json) | subscription; no per-token spend recorded |

Non-Codex seats: none. usage.json counts only the four submitted-run
sessions (toy sessions excluded).

## Reproduce it
1. Install BAND Desktop; create the seats above; paste each
   `mandates/<seat>.md` body as that seat's instructions; set harness/
   model/effort exactly as the table.
2. Fresh room, fresh result repository, saved/shared agent memory empty.
3. Dispatch: one message to @rane.aman28/coordinator naming workspace
   root, working folder, track, result repository, all four seats, the
   four spec paths in order, stage folder layout, complete-spec
   handoffs, Checker harness command per stage, and the 20:00 IST
   packaging deadline; work autonomously, ask the human nothing.
   That dispatch is the only human input; send nothing after it.
4. Per stage: `python -m harness run --track exposure --repo <result>
   --stage N --out <new-dir>`; final: `--all --mode isolated`;
   then `python -m harness check <result> --track exposure`.

## Known gaps
- All four stages finished in-room; no unfinished stage. Final
  isolated `--all` run was started Dec 21 evening (harness runner
  image build); claimed stage to be recorded here verbatim when it
  completes — until then the stage claim rests on in-room Checker
  passes (8/8, 12/12, 6/6, 6/6) and per-stage Docker/health checks.
- Held-back suites are the real grading; shipped checks are a small
  share, so spec corners beyond them are unverified by us.
- Work distribution: Coordinator sequenced/corrected, Builder
  implemented/committed each stage, Checker verified each stage,
  Integrator packaged + Docker/health-verified each stage and caught
  the empty-workspace defect.
