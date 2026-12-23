import { describe, expect, it } from "vitest";
import { pairsForWeek, playoffSeeds } from "./playoffs";
import type { FantasyTeam, League } from "./league";
import { DEFAULT_RULES } from "./rules";
import { PPR_SCORING } from "./scoring";

function team(slot: number, division = ""): FantasyTeam {
  return {
    id: `team-${slot + 1}`,
    name: `Team ${slot + 1}`,
    owner: `Owner ${slot + 1}`,
    color: "#000",
    starters: [],
    bench: [],
    division,
  };
}

function league(partial: Partial<League> & Pick<League, "teams" | "schedule" | "currentWeek">): League {
  return {
    version: 3,
    name: "La Familia",
    scoring: PPR_SCORING,
    rules: DEFAULT_RULES,
    ...partial,
  };
}

describe("pairsForWeek", () => {
  const teams = Array.from({ length: 10 }, (_, i) => team(i));
  const week1: Array<[number, number]> = [
    [0, 1],
    [2, 3],
    [4, 5],
    [6, 7],
    [8, 9],
  ];

  it("uses the saved slate during the regular season", () => {
    const l = league({
      currentWeek: 16,
      teams,
      schedule: [week1],
    });
    expect(pairsForWeek(l, new Map(), 1)).toEqual(week1);
  });

  it("builds week 16 semifinals even when the saved schedule has no playoff slate", () => {
    const l = league({
      currentWeek: 16,
      teams,
      schedule: Array.from({ length: 15 }, () => week1),
    });
    const pairs = pairsForWeek(l, new Map(), 16);
    expect(pairs).toHaveLength(2);
    const seeds = playoffSeeds(l, new Map()).map((row) => row.index);
    expect(pairs).toEqual([
      [seeds[0], seeds[3]],
      [seeds[1], seeds[2]],
    ]);
  });

  it("keeps week 17 empty until both semifinals have a winner", () => {
    const l = league({
      currentWeek: 16,
      teams,
      schedule: Array.from({ length: 15 }, () => week1),
    });
    expect(pairsForWeek(l, new Map(), 17)).toEqual([]);
  });
});
