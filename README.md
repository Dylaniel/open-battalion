# OpenBattalion™ — Tabletop Wargaming Army Builder

A mobile-first tabletop wargaming army builder, compatible with 10th-edition squad-based tabletop army lists. Build lists by faction and detachment, scale squads model group by model group with tier-based points, designate a Warlord, and run a phase-by-phase Battle Mode at the table.

> **Unofficial fan-made project:** OpenBattalion™ is an unofficial, fan-made tabletop wargaming army builder. It is not affiliated with, endorsed by, or sponsored by Games Workshop.

Everything runs in the browser: armies are saved to `localStorage`, and there is no backend or account system.

## Getting started

```bash
npm install
npm run dev
```

A clean clone runs wholly standalone using the committed prose-free 10th-edition dataset in `src/data/public/` (stats, points, composition/wargear rules, chapter overlays, and full ability name lists — zero verbatim GW rules prose). Then open [http://localhost:3000](http://localhost:3000). The UI is designed around a 390×844 phone shell.

| Script | Does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Static production export to `out/` (`output: 'export'`; `npm start` is not used) |
| `npm run lint` | ESLint with Prettier (auto-fix) |
| `npm run export:public-data` | Export canonical prose-free JSON from the private `warhammerEditionData` library into `src/data/public/` |
| `npm run link:data` | Optional: link local `warhammerEditionData/10th/` into gitignored `src/data/` and `raw-data/` (parser, `data-audit`, private-only tests) |
| `npm run parse:bsdata` | Regenerate full verbatim unit data in the private library from BattleScribe catalogues (see `scripts/README.md`) |
| `npm test` | Unit tests (Vitest) |
| `npm run verify` | Every local check at once: type-check, lint, tests, doc checks, no-game-data (`-- --data` adds the data audit) |

## Stack

Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 3.

## Layout

| Path | Contents |
|---|---|
| `src/app/` | Next.js entry (`layout.tsx`, `page.tsx`) |
| `src/components/` | UI: `OpenBattalionApp` (shell and tabs), `OpenBattalionTab` (army list), `ArmyDetailTab`, `UnitDetailTab`, `BattleModeTab`, modals, reference and profile tabs. See its README |
| `src/hooks/`, `src/utils/`, `src/types/` | Data loading, business logic (points, composition, storage, import and export), and the shared types in `army.ts`. See `src/utils/README.md` |
| `src/editions/` | What differs between 10th and 11th edition: factions, faction files, totals, warnings. See its README |
| `src/data/` | Faction unit data and detachments; read its README first |
| `scripts/` | Data pipeline scripts |
| `designs/` | Why the app is built the way it is, for parts that exist today (saved armies, wargear by model type, Crucible characters, prose-free public data) |
| `tasks/` | `tasks.md` (open work and decisions), a plan per large batch, `taskImplDesign/` (designs for work not built yet) and `TASKS_ARCHIVE.md` (completed work) |
| `.agents/` | `AGENTS.md` (engineering rules for every agent), `ORCHESTRATOR.md` (the orchestrator's role and policy), `RUNBOOK.md` (running and testing the app), `TABLETOP_RULES.md` (10th edition domain rules) |
| `.claude/` | Agent roles (`agents/`), procedures as skills (`skills/`), and rules for the files listed in each one's `paths:` (`rules/`). Claude Code reads these natively; `.agents/skills/` holds discovery stubs for Codex and Antigravity |
| `docs/archive/` | Superseded planning documents, kept for history |

## Working on this repo

AI agents start with `AGENTS.md` (Claude Code reaches it through `CLAUDE.md`), which says which guide applies to them. Contributors should read `.agents/AGENTS.md` before changing anything, the `README.md` of each folder they change, and `tasks/tasks.md` for what is in flight. A folder's `CLAUDE.md` only imports its README, so agents get it automatically.

## License & Trademark

Copyright (C) 2025–2026 Dylaniel.

OpenBattalion™'s source code is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, version 3 of the License, or (at your option) any later version, with additional terms under GPL-3.0 Section 7(c) and 7(e). It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See [`LICENSE`](LICENSE) for the full text.

**Trademark:** The name **OpenBattalion™**, associated logos, and official project branding are not licensed under GPL-3.0. All trademark rights are reserved; see [`TRADEMARK.md`](TRADEMARK.md) for what is permitted (including factual attribution and redistribution of unmodified code) and what requires prior written permission (including using the OpenBattalion™ name or branding for any modified fork or third-party public deployment).

The GPL-3.0 license covers this project's own source code only. All third-party game names, trademarks, rules text, and datasheet content remain the property of their respective owners (including Games Workshop), and the unit data derived from the BSData community catalogues is subject to that project's own terms; neither is licensed here.
