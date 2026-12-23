import type { SlimPlayer } from "../sleeper.functions";
import { teamTotals } from "@/components/fantasy/MatchupBoard";
import type { League } from "./league";

export const REGULAR_SEASON_WEEKS = 15;
export const SEMI_WEEK = 16;
export const FINAL_WEEK = 17;

export type RecordRow = {
  index: number;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
};

function records(league: League, byId: Map<string, SlimPlayer>): RecordRow[] {
  const rows: RecordRow[] = league.teams.map((_, index) => ({
    index,
    wins: 0,
    losses: 0,
    ties: 0,
    pointsFor: 0,
  }));
  const weeksPlayed = Math.min(REGULAR_SEASON_WEEKS, Math.max(0, league.currentWeek - 1));
  for (let week = 1; week <= weeksPlayed; week++) {
    for (const [homeIndex, awayIndex] of league.schedule[week - 1] ?? []) {
      const home = league.teams[homeIndex];
      const away = league.teams[awayIndex];
      const homeRecord = rows[homeIndex];
      const awayRecord = rows[awayIndex];
      if (!home || !away || !homeRecord || !awayRecord) continue;
      const homeScore = teamTotals(home, week, league, byId).actual;
      const awayScore = teamTotals(away, week, league, byId).actual;
      homeRecord.pointsFor += homeScore;
      awayRecord.pointsFor += awayScore;
      if (homeScore > awayScore) {
        homeRecord.wins++;
        awayRecord.losses++;
      } else if (awayScore > homeScore) {
        awayRecord.wins++;
        homeRecord.losses++;
      } else {
        homeRecord.ties++;
        awayRecord.ties++;
      }
    }
  }
  return rows;
}

const recordPoints = (row: RecordRow) => row.wins * 2 + row.ties;
const betterRecord = (left: RecordRow, right: RecordRow) =>
  recordPoints(right) - recordPoints(left) || right.pointsFor - left.pointsFor;

/** Top four: both division winners, then the next two teams by record. */
export function playoffSeeds(league: League, byId: Map<string, SlimPlayer>): RecordRow[] {
  const rows = records(league, byId).sort(betterRecord);
  const divisions = Array.from(
    new Set(league.teams.map((team) => team.division ?? "").filter(Boolean)),
  ).sort();
  if (divisions.length < 2) return rows.slice(0, 4);

  const winners = divisions
    .map((division) => rows.find((row) => league.teams[row.index]?.division === division))
    .filter((row): row is RecordRow => Boolean(row))
    .sort(betterRecord);
  const rest = rows.filter((row) => !winners.includes(row)).slice(0, 2);
  return [...winners, ...rest];
}

function scheduledPairs(league: League, week: number): Array<[number, number]> {
  const raw = league.schedule[week - 1];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (pair): pair is [number, number] =>
      Array.isArray(pair) &&
      Number.isInteger(pair[0]) &&
      Number.isInteger(pair[1]) &&
      !!league.teams[pair[0]] &&
      !!league.teams[pair[1]],
  );
}

function winnerIndex(
  league: League,
  byId: Map<string, SlimPlayer>,
  week: number,
  homeIndex: number,
  awayIndex: number,
): number | undefined {
  if (league.currentWeek <= week) return undefined;
  const home = league.teams[homeIndex];
  const away = league.teams[awayIndex];
  if (!home || !away) return undefined;
  const homeScore = teamTotals(home, week, league, byId).actual;
  const awayScore = teamTotals(away, week, league, byId).actual;
  if (homeScore === awayScore) return undefined;
  return homeScore > awayScore ? homeIndex : awayIndex;
}

/**
 * Head-to-head slate for a week. Regular season comes from the saved schedule.
 * Weeks 16–17 are the four-team playoffs, even when that schedule slot is empty.
 */
export function pairsForWeek(
  league: League,
  byId: Map<string, SlimPlayer>,
  week: number,
): Array<[number, number]> {
  if (week < SEMI_WEEK) return scheduledPairs(league, week);

  const seeds = playoffSeeds(league, byId);
  if (seeds.length < 4) return scheduledPairs(league, week);

  const semiA: [number, number] = [seeds[0]!.index, seeds[3]!.index];
  const semiB: [number, number] = [seeds[1]!.index, seeds[2]!.index];
  if (week === SEMI_WEEK) return [semiA, semiB];

  if (week === FINAL_WEEK) {
    const home = winnerIndex(league, byId, SEMI_WEEK, semiA[0], semiA[1]);
    const away = winnerIndex(league, byId, SEMI_WEEK, semiB[0], semiB[1]);
    if (home == null || away == null) return [];
    return [[home, away]];
  }

  return scheduledPairs(league, week);
}
