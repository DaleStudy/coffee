import { describe, expect, test } from "bun:test";
import { loadHistory, saveRound } from "./store.ts";
import { createTestDb } from "./testing.ts";
import type { Participant } from "./types.ts";

function people(...ids: string[]): Participant[] {
	return ids.map((id) => ({ id, username: `user-${id}` }));
}

describe("매칭 기록 저장소", () => {
	test("기록이 없는 역할은 빈 이력을 돌려준다", async () => {
		const db = createTestDb();

		expect(await loadHistory(db, "coffee")).toEqual({ matches: [] });
	});

	test("저장한 회차를 조 구성, 쓰레드 ID와 함께 다시 읽는다", async () => {
		const db = createTestDb();

		await saveRound(
			db,
			"coffee",
			[people("1", "2", "3"), people("4", "5")],
			["thread-1", null],
			new Date("2026-12-07T00:14:03Z"),
		);

		expect(await loadHistory(db, "coffee")).toEqual({
			matches: [
				{
					date: "2026-12-07",
					pairs: [
						["1", "2", "3"],
						["4", "5"],
					],
					threads: ["thread-1", null],
				},
			],
		});
	});

	test("회차를 매칭한 순서대로 돌려준다", async () => {
		const db = createTestDb();

		await saveRound(
			db,
			"coffee",
			[people("1", "2")],
			["b"],
			new Date("2026-12-21T00:00:00Z"),
		);
		await saveRound(
			db,
			"coffee",
			[people("1", "3")],
			["a"],
			new Date("2026-12-07T00:00:00Z"),
		);

		const { matches } = await loadHistory(db, "coffee");

		expect(matches.map((m) => m.date)).toEqual(["2026-12-07", "2026-12-21"]);
		expect(matches.map((m) => m.threads)).toEqual([["a"], ["b"]]);
	});

	test("다른 역할의 회차는 섞이지 않는다", async () => {
		const db = createTestDb();
		const matchedAt = new Date("2026-12-07T00:00:00Z");

		await saveRound(db, "coffee", [people("1", "2")], ["a"], matchedAt);
		await saveRound(db, "coffee-ui", [people("3", "4")], ["b"], matchedAt);

		const { matches } = await loadHistory(db, "coffee-ui");

		expect(matches).toHaveLength(1);
		expect(matches[0].pairs).toEqual([["3", "4"]]);
	});

	test("조원이 많아 여러 문장으로 나눠 저장해도 모두 읽힌다", async () => {
		const db = createTestDb();
		const groups = Array.from({ length: 40 }, (_, g) =>
			people(`${g}-a`, `${g}-b`, `${g}-c`),
		);

		await saveRound(
			db,
			"coffee",
			groups,
			groups.map((_, g) => `thread-${g}`),
		);

		const [round] = (await loadHistory(db, "coffee")).matches;

		expect(round.pairs).toHaveLength(40);
		expect(round.pairs.flat()).toHaveLength(120);
		expect(round.threads?.[39]).toBe("thread-39");
	});
});
