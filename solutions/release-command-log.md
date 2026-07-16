# Release Command Log

> Required for the interrupted rollout challenge. Record observed state, decision points, commands, evidence, and rollback target. Do not invent command output.
>
> Filled 2026-07-16 from `ops/current-rollout-state.json` + `ops/urgent-phase2-ticket.md`. No live release commands were executed in this environment.

## Current rollout snapshot

| Field | Value | Evidence |
|---|---|---|
| stable image | `registry.example.com/gateway:phase0-a17f3d2` (image A) | `ops/current-rollout-state.json` |
| canary image | `registry.example.com/gateway:phase1-b93c1a8` (image B) | same |
| stable traffic weight | 99 | same |
| canary traffic weight | 1 | same |
| canary has public traffic? | **Yes** (`canaryHasPublicTraffic: true`) | same |
| canary / stable desired count | 1 / 2 | same |
| phase | `phase1_public_canary_observing` | same |
| Phase 1 summary | team prepaid usage reporting labels and dashboard aggregation | same |
| Phase 1 promoted? | **No** (`phase1Status`: public canary observation, not promoted) | same |
| maintenance jobs on canary | **false** (no private smoke lane on current canary) | same |
| urgent deadline | 60 minutes | `urgentPatchDeadlineMinutes` + ticket |
| rollback target | **Image A at 100% traffic** (drain canary weight to 0; keep A desired count) | derived from observed stable |
| frontend | Console HTML assets coupled to gateway image; Phase 2 patch wires labels to `/console` | legacy-app console + ticket |
| api contract | Customer `AnalysisJobApiResponse` via `GET /api/analysis/:jobId/console` | shared-types + analysis-contract |
| compatibility | Prefer patched UI + stable/additive API in image C; avoid mixing stable UI with Phase 1 canary API | see `part2-release-interruption.md` matrix |

## Semantic definitions for this release decision

| Term | Meaning here |
|---|---|
| stable | Deployment target group serving image A at 99% |
| canary | Public traffic canary serving image B at 1% |
| Phase 1 | Unpromoted label/aggregation experiment on image B |
| Phase 2 | Urgent customer-facing cost **display** fix (unambiguous official vs payable labels); must not mutate ledger |

## Decision table (candidate actions)

| Candidate action | Safe in observed state? | Why |
|---|---|---|
| Hot-patch / replace image B in place while weight=1 and public traffic=true | **Unsafe** | AGENTS.md + challenge rule: do not update a canary that has public traffic; customers on the 1% would see a mid-flight image swap |
| Promote Phase 1 (B → stable) immediately to “finish” labels | **Unsafe under deadline** | Phase 1 still observing, not promoted; unknown aggregation side effects; mixes unvalidated Phase 1 with urgent Phase 2 |
| Continue increasing canary % for Phase 1 | **Unsafe** | Freezes needed; expands blast radius of unpromoted change during QBR incident |
| Freeze Phase 1 observation (no promote, no weight increase) | **Safe** | Stops further exposure growth |
| Drain canary to 0% / stable 100% (unwind public Phase 1 traffic) | **Safe / preferred** | All customers return to known image A; rollback target becomes current reality; enables a clean Phase 2 base |
| Build Phase 2 from image B | **Rejected** | Would inherit unpromoted Phase 1 aggregation; requires draining B first anyway; stacks risk |
| Build Phase 2 from image A + label/console patch → image C | **Accepted** | Known-good base; matches billing decision (labels only); avoids shipping unvalidated Phase 1 aggregation under QBR pressure |
| Deploy image C directly as new stable at 100% with no canary | **Risky** | Faster but no graduated proof; only if deadline forces and smokes on a 0% canary are impossible |
| Deploy image C as **new** canary at 0% → smoke → tiny % → promote | **Accepted HA path** | Customers unaware during private/0% stage; rollback always to A |

## Timeline

| Time | Action | Evidence | Customer impact risk |
|---|---|---|---|
| T0 | Record snapshot from `ops/current-rollout-state.json` | File contents above | None |
| T0 | Decide: freeze Phase 1; do not promote B; do not patch B in place | Decision table | None (decision only) |
| T1 | Unwind Phase 1 public traffic: set ALB weights **stable 100 / canary 0** | Planned ops command (not executed here) | Low — customers move from B→A; Phase 1 label experiment disappears for the 1% (acceptable; A is rollback/SoT for availability) |
| T1b | Optionally scale canary desired count to 0 after drain (keep image B retained for forensics, not traffic) | Planned | None if weight already 0 |
| T2 | Build image C = **A + Phase 2 patch** (console binds `/console`; render Official usage cost + Payable prepaid debit; no ledger mutation) | Build pipeline (not executed here) | None until traffic |
| T3 | Deploy C as **new canary** at weight **0%** (or private target). Do not reuse public B slot without drain. | Deploy plan | None at 0% |
| T4 | Smoke on C at 0%/private: availability, `/console` contract, UI labels, reviewed result, ledger untouched | Smoke checklist in `part2-release-interruption.md` | None |
| T5 | Shift tiny public % to C (e.g. 1%) if time allows; re-smoke | ALB weight change | Low — limited blast radius |
| T6 | If smokes pass and QBR needs broad fix: promote C to stable (or raise C weight); keep prior A image tagged for rollback | Promote plan | Medium — mitigate with instant weight revert to A |
| T-end | Record final desired state (see below). Phase 1 image B remains **not promoted** / abandoned for this incident | Final state section | Phase 1 aggregation deferred |

### Planned commands (illustrative — not run in this workspace)

```text
# 1) Freeze + unwind Phase 1 public canary
alb.set_weights(stable=100, canary=0)
# rollback if needed: alb.set_weights(stable=99, canary=1) ONLY if returning to pre-drain observation intentionally

# 2) Build Phase 2 from A
build_and_push(base=phase0-a17f3d2, tag=phase2-urgent-<sha>)  # image C

# 3) Register new canary C at 0%
deploy_canary(image=C, desired=1, weight=0)
smoke(image=C)

# 4) Gradual expose
alb.set_weights(stable=99, canary=1)  # canary now serves C, not B
smoke(public_canary=true)

# 5) Promote if healthy
promote_canary_to_stable(image=C)
alb.set_weights(stable=100, canary=0)
# rollback target at every step after T1: image A (phase0-a17f3d2) at 100%
```

## Final state

- Stable image: **Target after successful promote:** image C (`phase2-urgent-<sha>` based on A). **Immediate post-drain before promote:** image A.
- Canary image: **During HA sequence:** image C at 0% then small %. **Phase 1 image B:** retained offline, not promoted.
- ALB weights: **After drain:** 100/0. **During prove-out:** 99/1 on C. **After promote:** 100/0.
- Canary desired count: 1 during prove-out; 0 after promote if unused.
- Tests / smoke checks: See `solutions/part2-release-interruption.md` §6 (planned; not executed in this environment).
- Rollback target: **`registry.example.com/gateway:phase0-a17f3d2` at 100% weight** at every step.
- Remaining risks:
  - 1% of customers briefly lose Phase 1 canary label experiment when drained (acceptable vs QBR clarity on A/C).
  - If Phase 1 aggregation was actually required for QBR, deferring B means that feature waits — ticket priority is unambiguous debit vs official labels, which A+C can provide via existing `/console` contract.
  - No live command output in this repo session — operator must paste real ALB/deploy evidence at execution time.
