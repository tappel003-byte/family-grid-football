import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { League, FantasyTeam } from "@/lib/fantasy/league";
import { SLOTS, lineupForWeek } from "@/lib/fantasy/league";
import { gameInfoFor, headshotUrl, scoreFor, teamLogoUrl } from "@/lib/fantasy/hooks";
import { savedFinal, scoreOverride } from "@/lib/fantasy/store";
import {
  whatCouldveBeen,
  type WhatCouldveBeen,
} from "@/lib/fantasy/what-couldve-been";
import type { SlimPlayer } from "@/lib/sleeper.functions";
import { useAuth } from "@/lib/auth";
import { AlertTriangle } from "lucide-react";
import { PlayerCell, isInactive, isOnField } from "./PlayerCell";
import { PlayerCardTrigger } from "./PlayerSheet";
import { cn } from "@/lib/utils";
import { teamLogo } from "@/lib/fantasy/logos";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";



export function teamTotals(team: FantasyTeam, week: number, league: League, byId: Map<string, SlimPlayer>) {
  const viewed = lineupForWeek(team, league, week);
  let actual = 0;
  let projected = 0;
  /** Projected points still to come from players whose games aren't over. */
  let remaining = 0;
  const past = week < league.currentWeek;
  for (const id of viewed.starters) {
    const p = id ? byId.get(id) : undefined;
    if (!p) continue;
    const s = scoreFor(p, week, league);
    actual += s.actual;
    projected += s.projected;
    if (past) continue;
    const g = gameInfoFor(p.team, week);
    if (g?.status === "final") continue;
    // No game row yet (bye feed gap / week just rolled) still counts as "hasn't played".
    const share =
      !g || g.status === "none" || g.status === "scheduled"
        ? 1
        : Math.max(0, Math.min(1, (g.secondsLeft ?? 1800) / 3600));
    remaining += Math.max(0, s.projected) * share;
  }
  const slot = league.teams.findIndex((t) => t.id === team.id);
  const fixed = slot >= 0 ? scoreOverride(week, slot) : undefined;
  const saved = slot >= 0 && past ? savedFinal(week, slot) : undefined;
  const finalActual = fixed ?? saved ?? actual;
  const done = past || fixed != null;
  return {
    actual: Math.round(finalActual * 10) / 10,
    projected: Math.round((done ? finalActual : actual + remaining) * 10) / 10,
    remaining: done ? 0 : remaining,
    corrected: fixed != null,
  };
}

/** Chance the home team wins, from live projected totals and points still to play. */
function winChance(h: { projected: number; remaining: number }, a: { projected: number; remaining: number }) {
  const diff = h.projected - a.projected;
  const left = h.remaining + a.remaining;
  if (left < 0.5) return diff > 0 ? 1 : diff < 0 ? 0 : 0.5;
  const sd = Math.max(1, 1.6 * Math.sqrt(left));
  const z = diff / sd;
  return 1 / (1 + Math.exp(-1.702 * z));
}

function WinBar({ home, away, chance, done }: { home: FantasyTeam; away: FantasyTeam; chance: number; done: boolean }) {
  let hp = Math.round(chance * 100);
  if (!done) hp = Math.max(1, Math.min(99, hp));
  const ap = 100 - hp;
  const label = (p: number) => (done ? `${p}%` : p >= 99 ? ">99%" : p <= 1 ? "<1%" : `${p}%`);
  return (
    <div className="mt-2 w-full max-w-xs">
      <div className="flex justify-between text-xs font-bold tabular-nums">
        <span className={cn(hp >= ap ? "text-primary" : "text-muted-foreground")}>{label(hp)}</span>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {done ? "Final share" : "Win chance · estimate"}
        </span>
        <span className={cn(ap > hp ? "text-primary" : "text-muted-foreground")}>{label(ap)}</span>
      </div>
      <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-muted" aria-label={`${home.name} ${hp}%, ${away.name} ${ap}%`}>
        <div className="h-full bg-primary transition-all duration-700" style={{ width: `${hp}%` }} />
        <div className="h-full flex-1 bg-muted-foreground/30" />
      </div>
    </div>
  );
}

/** Win-loss record from finished weeks (same math as Standings). */
export function teamRecord(team: FantasyTeam, league: League, byId: Map<string, SlimPlayer>) {
  const idx = league.teams.findIndex((t) => t.id === team.id);
  let w = 0, l = 0, t = 0;
  for (let wk = 1; wk < league.currentWeek; wk++) {
    for (const [h, a] of league.schedule[wk - 1] ?? []) {
      if (h !== idx && a !== idx) continue;
      const opp = league.teams[h === idx ? a : h];
      if (!opp) continue;
      const me = teamTotals(team, wk, league, byId).actual;
      const them = teamTotals(opp, wk, league, byId).actual;
      if (me > them) w++;
      else if (them > me) l++;
      else t++;
    }
  }
  return `${w}-${l}${t ? `-${t}` : ""}`;
}

/** How many starters are playing right now, how many haven't played, and game minutes left. */
function teamLiveStatus(team: FantasyTeam, week: number, byId: Map<string, SlimPlayer>) {
  let playing = 0;
  let yetToPlay = 0;
  let secondsLeft = 0;
  for (const id of team.starters) {
    const p = id ? byId.get(id) : undefined;
    if (!p) continue;
    const game = gameInfoFor(p.team, week);
    if (game?.status === "live") playing += 1;
    if (game?.status === "scheduled") yetToPlay += 1;
    secondsLeft += game?.secondsLeft ?? (game?.status === "scheduled" ? 3600 : 0);
  }
  return { playing, yetToPlay, minutesLeft: Math.round(secondsLeft / 60) };
}

function StatusBox({
  team,
  week,
  byId,
  projected,
  align = "left",
}: {
  team: FantasyTeam;
  week: number;
  byId: Map<string, SlimPlayer>;
  projected: number;
  align?: "left" | "right";
}) {
  const live = teamLiveStatus(team, week, byId);
  const rows: Array<[string, string]> = [
    ["Playing now", String(live.playing)],
    ["Yet to play", String(live.yetToPlay)],
    ["Proj total", projected.toFixed(1)],
    ["Mins left", String(live.minutesLeft)],
  ];
  return (
    <div className={cn("min-w-0", align === "right" && "text-right")}>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className={cn("flex items-baseline gap-1.5", align === "right" && "justify-end")}>
            <dt className="truncate text-xs text-muted-foreground">{label}:</dt>
            <dd className="font-display text-sm font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function TeamCrest({ team, size = "md" }: { team: FantasyTeam; size?: "md" | "lg" }) {
  const logo = teamLogo(team.name);
  const [zoom, setZoom] = useState(false);
  const box = size === "lg" ? "h-14 w-14" : "h-11 w-11";
  const initials = team.name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("");
  if (logo) {
    return (
      <>
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setZoom(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              setZoom(true);
            }
          }}
          aria-label={`View ${team.name} helmet`}
          title="Tap to enlarge"
          className={cn(
            "block shrink-0 cursor-zoom-in transition-transform hover:scale-110 active:scale-95",
            box,
          )}
        >
          <img
            src={logo}
            alt={`${team.name} logo`}
            className="h-full w-full object-contain drop-shadow-sm"
            loading="lazy"
          />
        </span>

        <Dialog open={zoom} onOpenChange={setZoom}>
          <DialogContent className="w-[calc(100vw-3rem)] max-w-sm rounded-2xl p-6">
            <DialogTitle className="text-center font-display text-xl font-bold">
              {team.name}
            </DialogTitle>
            <img
              src={logo}
              alt={`${team.name} logo`}
              className="mx-auto h-56 w-56 object-contain"
            />
            <p className="text-center text-sm text-muted-foreground">{team.owner}</p>
          </DialogContent>
        </Dialog>
      </>
    );
  }
  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center rounded-2xl font-display font-bold text-white",
        box,
        size === "lg" ? "text-2xl" : "text-lg",
      )}
      style={{ backgroundColor: team.color }}
    >
      {initials}
    </div>
  );
}



function Side({
  player,
  align,
  week,
  league,
  flagged,
  roasted,
}: {
  player: SlimPlayer | undefined;
  align: "left" | "right";
  week: number;
  league: League;
  flagged: boolean;
  roasted?: boolean;
}) {
  if (!player) {
    return (
      <div className={cn("py-2 text-muted-foreground", align === "right" && "text-right")}>
        Empty slot
      </div>
    );
  }
  const s = scoreFor(player, week, league);
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-lg",
        flagged && "-mx-2 bg-injury-out/15 px-2 py-1",
        !flagged && roasted && "-mx-2 bg-primary/10 px-2 py-1 ring-1 ring-primary/45",
        !flagged && !roasted && isOnField(player, week) && "-mx-2 bg-live/10 px-2 py-1 ring-1 ring-live/50",
        align === "right" && "flex-row-reverse",
      )}
    >
      <PlayerCardTrigger player={player} week={week} league={league} className="flex-1">
        <PlayerCell player={player} align={align} week={week} />
      </PlayerCardTrigger>
      <div className={cn("shrink-0", align === "right" ? "text-left" : "text-right")}>
        <div className="font-display text-2xl font-bold tabular-nums">{s.actual.toFixed(1)}</div>
        <div className="text-xs text-muted-foreground">
          proj {s.projected.toFixed(1)}
        </div>
      </div>
    </div>
  );
}

function MobileSide({
  player,
  align,
  week,
  league,
  flagged,
  roasted,
}: {
  player: SlimPlayer | undefined;
  align: "left" | "right";
  week: number;
  league: League;
  flagged: boolean;
  roasted?: boolean;
}) {
  if (!player) {
    return (
      <div
        className={cn(
          "flex min-h-28 items-center text-sm text-muted-foreground",
          align === "right" ? "justify-end text-right" : "justify-start",
        )}
      >
        Empty slot
      </div>
    );
  }

  const score = scoreFor(player, week, league);

  return (
    <div
      className={cn(
        "min-h-36 min-w-0 rounded-md p-2",
        align === "right" && "text-right",
        flagged && "bg-injury-out/15",
        !flagged && roasted && "bg-primary/10 ring-1 ring-primary/45",
        !flagged && !roasted && isOnField(player, week) && "bg-live/10 ring-1 ring-live/50",
      )}
    >
      <PlayerCardTrigger player={player} week={week} league={league}>
        <PlayerCell player={player} align={align} compact mobileMatchup week={week} />
      </PlayerCardTrigger>
      <div className={cn("mt-2 border-t border-border/70 pt-2", align === "right" && "text-right")}>
        <div className="font-display text-2xl font-bold tabular-nums">{score.actual.toFixed(1)}</div>
        <div className="text-xs font-medium text-muted-foreground">
          Projected {score.projected.toFixed(1)}
        </div>
      </div>
    </div>
  );
}

export function MatchupBoard({
  league,
  byId,
  week,
  home,
  away,
}: {
  league: League;
  byId: Map<string, SlimPlayer>;
  week: number;
  home: FantasyTeam;
  away: FantasyTeam;
}) {
  const homeView = lineupForWeek(home, league, week);
  const awayView = lineupForWeek(away, league, week);
  const h = teamTotals(homeView, week, league, byId);
  const a = teamTotals(awayView, week, league, byId);

  const inactivePlayers = [homeView, awayView].flatMap((team) =>
    team.starters
      .map((id) => (id ? byId.get(id) : undefined))
      .filter((p): p is SlimPlayer => !!p && isInactive(p.injury))
      .map((p) => ({ team, player: p })),
  );

  const { user } = useAuth();
  const mySide: "home" | "away" | null =
    user && home.userId === user.id ? "home" : user && away.userId === user.id ? "away" : null;
  const scoreFn = (player: SlimPlayer) => scoreFor(player, week, league).actual;
  const remainingFn = (player: SlimPlayer) => playerRemaining(player, week, league);
  // Only roast YOUR lineup — never the opponent's.
  const myCouldve =
    mySide === "home"
      ? whatCouldveBeen({
          team: homeView,
          opponentPts: a.actual,
          opponentRemaining: a.remaining,
          byId,
          scoreFn,
          remainingFn,
        })
      : mySide === "away"
        ? whatCouldveBeen({
            team: awayView,
            opponentPts: h.actual,
            opponentRemaining: h.remaining,
            byId,
            scoreFn,
            remainingFn,
          })
        : null;
  const myRoast = new Set(myCouldve?.verdict ? myCouldve.highlightIds : []);

  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <header className="border-b bg-secondary/60 p-4 sm:p-5">
        <div className="grid grid-cols-2 items-start gap-x-3 gap-y-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center md:gap-3">
          <Link
            to="/team/$teamId"
            params={{ teamId: home.id }}
            className="order-1 flex min-w-0 flex-col items-center gap-2 text-center md:flex-row md:gap-3 md:text-left"
          >
            <TeamCrest team={home} size="lg" />
            <div className="min-w-0">
              <div className="text-balance font-display text-base font-bold leading-tight sm:text-lg md:truncate md:text-xl">
                {home.name}
              </div>
              <div className="truncate text-sm text-muted-foreground">
                <span className="font-semibold tabular-nums">({teamRecord(home, league, byId)})</span> {home.owner}
              </div>
              <div className="mt-1 font-display text-sm font-bold text-primary">Projected {h.projected.toFixed(1)}</div>
            </div>
          </Link>
          <div className="order-3 col-span-2 flex flex-col items-center text-center md:order-2 md:col-span-1">
            <div className="mb-1 rounded-md border bg-card px-2.5 py-1 font-display text-sm font-bold uppercase tracking-wider text-foreground shadow-sm">
              Week {week}
            </div>
            <div className="font-display text-3xl font-bold tabular-nums sm:text-5xl">
              {h.actual.toFixed(1)}
              <span className="mx-2 text-muted-foreground">–</span>
              {a.actual.toFixed(1)}
            </div>
            <WinBar
              home={home}
              away={away}
              chance={winChance(h, a)}
              done={week < league.currentWeek || (h.corrected && a.corrected) || (h.remaining + a.remaining < 0.01 && teamLiveStatus(home, week, byId).minutesLeft === 0 && teamLiveStatus(away, week, byId).minutesLeft === 0)}
            />
            {(h.corrected || a.corrected) && (
              <div className="mt-1 text-xs font-semibold uppercase tracking-wide text-primary">
                Final score set by the commissioner
              </div>
            )}
          </div>
          <Link
            to="/team/$teamId"
            params={{ teamId: away.id }}
            className="order-2 flex min-w-0 flex-col items-center gap-2 text-center md:order-3 md:flex-row-reverse md:gap-3 md:text-right"
          >
            <TeamCrest team={away} size="lg" />
            <div className="min-w-0">
              <div className="text-balance font-display text-base font-bold leading-tight sm:text-lg md:truncate md:text-xl">
                {away.name}
              </div>
              <div className="truncate text-sm text-muted-foreground">
                <span className="font-semibold tabular-nums">({teamRecord(away, league, byId)})</span> {away.owner}
              </div>
              <div className="mt-1 font-display text-sm font-bold text-primary">Projected {a.projected.toFixed(1)}</div>
            </div>
          </Link>
          <div className="order-4 col-span-2 grid grid-cols-2 gap-3 border-t pt-3 sm:gap-6 md:col-span-3">
            <StatusBox team={home} week={week} byId={byId} projected={h.projected} />
            <StatusBox team={away} week={week} byId={byId} projected={a.projected} align="right" />
          </div>
        </div>
      </header>

      {inactivePlayers.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-3 border-b-2 border-injury-out bg-injury-out/15 px-4 py-3"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-injury-out" />
          <p className="text-base font-semibold leading-snug">
            <span className="text-injury-out">Inactive players in starting slots:</span>{" "}
            {inactivePlayers.map(({ team, player }, i) => (
              <span key={player.id}>
                {i > 0 && ", "}
                <Link
                  to="/team/$teamId"
                  params={{ teamId: team.id }}
                  className="underline decoration-2 underline-offset-2 hover:text-injury-out"
                  aria-label={`Open ${team.name} roster to replace ${player.name}`}
                >
                  {player.name} ({team.name})
                </Link>
              </span>
            ))}
          </p>
        </div>
      )}

      <p className="border-b py-1.5 text-center text-xs italic text-muted-foreground">
        Tap any player for scoring summary
      </p>

      <div className="divide-y md:hidden">
        {SLOTS.map((slot, i) => {
          const hp = homeView.starters[i] ? byId.get(homeView.starters[i]!) : undefined;
          const ap = awayView.starters[i] ? byId.get(awayView.starters[i]!) : undefined;
          const hpOut = !!hp && isInactive(hp.injury);
          const apOut = !!ap && isInactive(ap.injury);
          return (
            <div key={`mobile-${slot}-${i}`} className="grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)] items-stretch gap-1 px-2 py-3">
               <MobileSide
                 player={hp}
                 align="left"
                 week={week}
                 league={league}
                 flagged={hpOut}
                 roasted={mySide === "home" && !!hp && myRoast.has(hp.id)}
               />
              <div className="flex items-center justify-center border-x border-border/70 bg-secondary/45 px-1">
                <span className="text-center font-display text-xs font-bold uppercase text-muted-foreground">{slot}</span>
              </div>
               <MobileSide
                 player={ap}
                 align="right"
                 week={week}
                 league={league}
                 flagged={apOut}
                 roasted={mySide === "away" && !!ap && myRoast.has(ap.id)}
               />
            </div>
          );
        })}
      </div>

      <div className="hidden divide-y md:block">
        {SLOTS.map((slot, i) => {
          const hp = homeView.starters[i] ? byId.get(homeView.starters[i]!) : undefined;
          const ap = awayView.starters[i] ? byId.get(awayView.starters[i]!) : undefined;
          const hpOut = !!hp && isInactive(hp.injury);
          const apOut = !!ap && isInactive(ap.injury);
          return (
            <div
              key={`${slot}-${i}`}
              className="grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] items-center gap-4 p-4"
            >
              <Side
                player={hp}
                align="left"
                week={week}
                league={league}
                flagged={hpOut}
                roasted={mySide === "home" && !!hp && myRoast.has(hp.id)}
              />
              <div className="text-center font-display text-sm font-bold uppercase tracking-widest text-muted-foreground">
                {slot}
              </div>
              <Side
                player={ap}
                align="right"
                week={week}
                league={league}
                flagged={apOut}
                roasted={mySide === "away" && !!ap && myRoast.has(ap.id)}
              />
            </div>
          );
        })}
      </div>

      {/* Slimmer than starters: face · name (2 lines) · pos · total. */}
      {(() => {
        const homeStarterIds = new Set(homeView.starters.filter(Boolean) as string[]);
        const awayStarterIds = new Set(awayView.starters.filter(Boolean) as string[]);
        const homeBench = homeView.bench
          .filter((id) => !homeStarterIds.has(id))
          .map((id) => byId.get(id))
          .filter((p): p is SlimPlayer => !!p);
        const awayBench = awayView.bench
          .filter((id) => !awayStarterIds.has(id))
          .map((id) => byId.get(id))
          .filter((p): p is SlimPlayer => !!p);
        const rows = Math.max(homeBench.length, awayBench.length);
        if (rows === 0) return null;
        return (
          <>
            <div className="border-t bg-secondary/50 px-4 py-2">
              <h3 className="text-center font-display text-xs font-bold uppercase tracking-widest text-muted-foreground">
                Bench
              </h3>
            </div>
            <div className="divide-y bg-secondary/20">
              {Array.from({ length: rows }, (_, i) => (
                <div
                  key={`bn-${i}`}
                  className="grid grid-cols-[minmax(0,1fr)_2.25rem_minmax(0,1fr)] items-center gap-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1fr)] sm:gap-3 sm:px-4 sm:py-3"
                >
                  <BenchSide
                    player={homeBench[i]}
                    align="left"
                    week={week}
                    league={league}
                    roasted={mySide === "home" && !!homeBench[i] && myRoast.has(homeBench[i]!.id)}
                  />
                  <div className="text-center font-display text-[10px] font-bold uppercase tracking-widest text-muted-foreground sm:text-xs">
                    BN
                  </div>
                  <BenchSide
                    player={awayBench[i]}
                    align="right"
                    week={week}
                    league={league}
                    roasted={mySide === "away" && !!awayBench[i] && myRoast.has(awayBench[i]!.id)}
                  />
                </div>
              ))}
            </div>
          </>
        );
      })()}

      {myCouldve && (
        <WhatCouldveBeenChip
          result={myCouldve}
          byId={byId}
          week={week}
          league={league}
        />
      )}
    </section>
  );
}

/** Points still to come for one player (0 when final / bye). */
function playerRemaining(player: SlimPlayer, week: number, league: League): number {
  if (week < league.currentWeek) return 0;
  const game = gameInfoFor(player.team, week);
  if (!game || game.status === "none" || game.status === "final") return 0;
  const s = scoreFor(player, week, league);
  const share =
    game.status === "scheduled"
      ? 1
      : Math.max(0, Math.min(1, (game.secondsLeft ?? 1800) / 3600));
  return Math.max(0, s.projected) * share;
}

function swapLabel(name: string) {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1]! : name;
}

/** Compact player face + last name + points — not tied to the matchup columns. */
function PlayerChip({
  player,
  name,
  pts,
  muted,
}: {
  player: SlimPlayer | undefined;
  name: string;
  pts: number;
  muted?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-[11rem] items-center gap-1.5 rounded-full border bg-card px-2 py-1 text-sm font-semibold leading-none",
        muted ? "border-border text-muted-foreground" : "border-primary/40 text-foreground",
      )}
    >
      {player ? (
        <img
          src={headshotUrl(player.id, player.pos, player.team)}
          alt=""
          loading="lazy"
          className={cn(
            "h-6 w-6 shrink-0 rounded-full bg-muted object-cover ring-1",
            muted ? "ring-border opacity-80" : "ring-primary/50",
          )}
          onError={(e) => {
            e.currentTarget.src = teamLogoUrl(player.team);
          }}
        />
      ) : null}
      <span className="truncate">{swapLabel(name)}</span>
      <span className="shrink-0 font-display tabular-nums">{pts.toFixed(1)}</span>
    </span>
  );
}

/** Your roast only — standalone chip under Bench, not a left/right matchup column. */
function WhatCouldveBeenChip({
  result,
  byId,
  week,
  league,
}: {
  result: WhatCouldveBeen;
  byId: Map<string, SlimPlayer>;
  week: number;
  league: League;
}) {
  if (!result.verdict) return null;
  const won = result.verdict === "would_have_won";
  const ptsFor = (id: string) => {
    const player = byId.get(id);
    return player ? scoreFor(player, week, league).actual : 0;
  };
  return (
    <div className="border-t px-3 py-3 sm:px-4 sm:py-4">
      <div className="rounded-2xl border border-primary/25 bg-primary/5 px-3 py-3 sm:px-4 sm:py-3.5">
        <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          What could&apos;ve been
        </p>
        <p
          className={cn(
            "mt-1 font-display text-sm font-bold leading-snug sm:text-base",
            won ? "text-primary" : "text-foreground",
          )}
        >
          {won
            ? "You didn't start your best lineup — and it cost you the week"
            : "You didn't start your best lineup, but it didn't matter anyway"}
        </p>
        <ul className="mt-3 flex flex-col gap-2">
          {result.swaps.map((swap) => (
            <li
              key={`${swap.inId}-${swap.outId}`}
              className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"
            >
              <span className="text-xs font-semibold uppercase tracking-wide">Start</span>
              <PlayerChip
                player={byId.get(swap.inId)}
                name={swap.inName}
                pts={ptsFor(swap.inId)}
              />
              <span className="text-xs font-semibold uppercase tracking-wide">over</span>
              <PlayerChip
                player={byId.get(swap.outId)}
                name={swap.outName}
                pts={ptsFor(swap.outId)}
                muted
              />
            </li>
          ))}
        </ul>
        <p className="mt-2.5 text-xs tabular-nums text-muted-foreground/80">
          {result.actualPts.toFixed(1)}
          <span className="mx-1">→</span>
          {result.bestPts.toFixed(1)}
          <span className="mx-1 text-muted-foreground/60">vs</span>
          {result.oppPts.toFixed(1)}
        </p>
      </div>
    </div>
  );
}

/** Bench cell: face + 2-line name + position + total. */
function BenchSide({
  player,
  align,
  week,
  league,
  roasted,
}: {
  player: SlimPlayer | undefined;
  align: "left" | "right";
  week: number;
  league: League;
  roasted?: boolean;
}) {
  if (!player) {
    return <div className={cn("min-h-14", align === "right" && "text-right")} />;
  }
  const s = scoreFor(player, week, league);
  return (
    <PlayerCardTrigger player={player} week={week} league={league} className="min-w-0">
      <div
        className={cn(
          "flex min-w-0 items-center gap-2.5 rounded-md",
          align === "right" && "flex-row-reverse text-right",
          roasted && "-mx-1 bg-primary/10 px-1 py-0.5 ring-1 ring-primary/45",
        )}
      >
        <div className="relative shrink-0">
          <img
            src={headshotUrl(player.id, player.pos, player.team)}
            alt=""
            loading="lazy"
            className="h-11 w-11 rounded-full bg-muted object-cover ring-1 ring-border"
            onError={(e) => {
              e.currentTarget.src = teamLogoUrl(player.team);
            }}
          />
          {player.pos !== "DEF" && (
            <img
              src={teamLogoUrl(player.team)}
              alt=""
              loading="lazy"
              className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full bg-background p-px ring-1 ring-border"
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-semibold leading-snug">{player.name}</span>
          <span className="mt-0.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {player.team} · {player.pos}
          </span>
        </div>
        <div className={cn("shrink-0", align === "right" ? "text-left" : "text-right")}>
          <div className="font-display text-lg font-bold tabular-nums leading-none">
            {s.actual.toFixed(1)}
          </div>
          <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
            proj {s.projected.toFixed(1)}
          </div>
        </div>
      </div>
    </PlayerCardTrigger>
  );
}

export { TeamCrest };
