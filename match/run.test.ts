import { describe, expect, mock, test } from "bun:test";
import type { Database } from "../src/db/index.ts";
import { groupMembers } from "../src/db/schema.ts";
import { runCheckIn, runMatch, runRemind } from "./run.ts";
import { loadHistory, saveRound } from "./store.ts";
import { createTestDb } from "./testing.ts";

// data/roles.json 의 테스트 역할 (수동 매칭, 2인 1조)
const ROLE = "coffee-test";
const ROLE_ID = "1482772179656376340";
const ENV = { DISCORD_BOT_TOKEN: "test-token", DISCORD_SERVER_ID: "server" };
const BOT_MESSAGE = { author: { bot: true } };

/**
 * Discord API를 흉내 낸다. 역할 멤버 4명이 있고, 쓰레드 생성은 threadStatus로 답한다
 */
function mockDiscord({
	threadStatus = 200,
	failing = "",
	metUserId = "",
} = {}) {
	const calls: { method: string; url: string }[] = [];

	globalThis.fetch = mock(
		async (url: string | URL | Request, options?: RequestInit) => {
			const urlStr = url.toString();
			const method = options?.method ?? "GET";
			calls.push({ method, url: urlStr });

			if (urlStr.includes("/members?")) {
				const members = ["1", "2", "3", "4"].map((id) => ({
					user: { id, username: `user-${id}` },
					roles: [ROLE_ID],
				}));
				return new Response(JSON.stringify(members), { status: 200 });
			}
			if (urlStr.endsWith("/threads")) {
				const id = `thread-${calls.filter((c) => c.url.endsWith("/threads")).length}`;
				return new Response(JSON.stringify({ id }), { status: threadStatus });
			}
			if (failing && urlStr.includes(failing)) {
				return new Response(null, { status: 403 });
			}
			if (method === "PUT") return new Response(null, { status: 204 });
			if (urlStr.includes("/reactions/")) {
				return Response.json([{ id: metUserId }]);
			}
			if (urlStr.endsWith("/messages/message")) {
				const count_details = { normal: metUserId ? 2 : 1, burst: 0 };
				const reaction = { emoji: { name: "✅" }, me: true, count_details };
				return Response.json({ reactions: [reaction] });
			}
			if (method === "POST" && urlStr.endsWith("/messages")) {
				return Response.json({ id: "message" });
			}
			if (urlStr.includes("/messages")) {
				return new Response(JSON.stringify([BOT_MESSAGE]), { status: 200 });
			}
			// 채널 조회: 포럼 채널
			return new Response(JSON.stringify({ type: 15 }), { status: 200 });
		},
	) as unknown as typeof fetch;

	return calls;
}

describe("runMatch", () => {
	test("매칭 결과를 쓰레드로 발표하고 회차를 저장한다", async () => {
		const db = createTestDb();
		mockDiscord();

		const result = await runMatch(db, ENV, { role: ROLE, force: true });

		const [round] = (await loadHistory(db, ROLE)).matches;
		expect(result.unannounced).toEqual([]);
		expect(round.pairs.flat().sort()).toEqual(["1", "2", "3", "4"]);
		expect(round.threads).toEqual(["thread-1", "thread-2"]);
	});

	test("발표하지 못한 조는 null로 저장하고 결과에 알린다", async () => {
		const db = createTestDb();
		mockDiscord({ threadStatus: 403 });

		const result = await runMatch(db, ENV, { role: ROLE, force: true });

		const [round] = (await loadHistory(db, ROLE)).matches;
		expect(result.unannounced).toEqual([
			"테스트 커피챗 1조",
			"테스트 커피챗 2조",
		]);
		expect(round.threads).toEqual([null, null]);
	});

	test("매칭할 때가 아닌 역할은 건너뛴다", async () => {
		const db = createTestDb();
		const calls = mockDiscord();

		const result = await runMatch(db, ENV, { role: ROLE });

		expect(calls).toHaveLength(0);
		expect(result.log[0]).toContain("아직 매칭 주기가 되지 않았습니다");
		expect((await loadHistory(db, ROLE)).matches).toHaveLength(0);
	});

	test("dry run은 결과만 돌려주고 발표와 저장을 하지 않는다", async () => {
		const db = createTestDb();
		const calls = mockDiscord();

		const result = await runMatch(db, ENV, { role: ROLE, dryRun: true });

		expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
		expect(result.log[0]).toContain("[dry run]");
		expect((await loadHistory(db, ROLE)).matches).toHaveLength(0);
	});
});

describe("runRemind", () => {
	const members = [{ id: "1", username: "user-1" }];

	test("마지막 회차의 조용한 쓰레드에 리마인드를 보낸다", async () => {
		const db = createTestDb();
		const calls = mockDiscord();
		const longAgo = new Date("2026-01-05T00:00:00Z");
		await saveRound(db, ROLE, [members], ["old-thread"], longAgo);
		await saveRound(db, ROLE, [members], ["new-thread"], new Date());

		const result = await runRemind(db, ENV, { role: ROLE, force: true });

		expect(result.log[0]).toContain("1개 조에 리마인드를 보냈습니다");
		expect(calls.filter((c) => c.method === "POST")).toEqual([
			{ method: "POST", url: expect.stringContaining("/new-thread/messages") },
		]);
	});

	test("매칭 후 3일이 안 됐으면 건너뛴다", async () => {
		const db = createTestDb();
		const calls = mockDiscord();
		await saveRound(db, ROLE, [members], ["thread"], new Date());

		const result = await runRemind(db, ENV, { role: ROLE });

		expect(calls).toHaveLength(0);
		expect(result.log[0]).toContain("아직 리마인드할 때가 아닙니다");
	});

	test("매칭 기록이 없는 역할은 건너뛴다", async () => {
		const db = createTestDb();
		const calls = mockDiscord();

		const result = await runRemind(db, ENV, { role: ROLE, force: true });

		expect(calls).toHaveLength(0);
		expect(result.log[0]).toContain("매칭 기록이 없어 건너뜁니다");
	});
});

describe("runCheckIn", () => {
	const groups = [
		[{ id: "1", username: "user-1" }],
		[{ id: "2", username: "user-2" }],
		[{ id: "3", username: "user-3" }],
	];
	const messagesTo = (calls: { method: string; url: string }[]) =>
		calls
			.filter((c) => c.method === "POST")
			.map((c) => c.url.match(/channels\/(.+)\/messages/)?.[1]);

	test("마지막 회차에서 쓰레드가 있는 조에 한 번만 보낸다", async () => {
		const db = createTestDb();
		const calls = mockDiscord();
		const longAgo = new Date("2026-01-05T00:00:00Z");
		await saveRound(db, ROLE, groups, ["old-1", "old-2", "old-3"], longAgo);
		await saveRound(db, ROLE, groups, ["new-1", null, "new-3"]);

		const first = await runCheckIn(db, ENV, { role: ROLE, force: true });
		await runCheckIn(db, ENV, { role: ROLE, force: true });

		expect(first.unsent).toEqual([]);
		expect(messagesTo(calls)).toEqual(["new-1", "new-3"]);
	});

	test("보내지 못한 조를 알리고, 다시 실행하면 그 조에만 보낸다", async () => {
		const db = createTestDb();
		mockDiscord({ failing: "/t-2/" });
		await saveRound(db, ROLE, groups, ["t-1", "t-2", "t-3"]);

		const failed = await runCheckIn(db, ENV, { role: ROLE, force: true });
		const calls = mockDiscord();
		const retried = await runCheckIn(db, ENV, { role: ROLE, force: true });

		expect(failed.unsent).toEqual(["테스트 커피챗 2조"]);
		expect(retried.unsent).toEqual([]);
		expect(messagesTo(calls)).toEqual(["t-2"]);
	});

	test("이모지를 달지 못한 조는 다시 실행하면 메시지 없이 이모지만 단다", async () => {
		const db = createTestDb();
		mockDiscord({ failing: "/reactions/" });
		await saveRound(db, ROLE, groups, ["t-1", null, null]);

		const failed = await runCheckIn(db, ENV, { role: ROLE, force: true });
		const calls = mockDiscord();
		await runCheckIn(db, ENV, { role: ROLE, force: true });

		expect(failed.unsent).toEqual(["테스트 커피챗 1조"]);
		expect(messagesTo(calls)).toEqual([]);
		expect(calls.filter((c) => c.method === "PUT")).toHaveLength(4);
	});

	test("보낼 때가 아닌 역할은 건너뛴다", async () => {
		const db = createTestDb();
		const calls = mockDiscord();
		await saveRound(db, ROLE, groups, ["t-1", "t-2", "t-3"]);

		const result = await runCheckIn(db, ENV, { role: ROLE });

		expect(calls).toHaveLength(0);
		expect(result.log[0]).toContain("확인 메시지를 보낼 때가 아닙니다");
	});
});

describe("runMatch의 참여 결과 저장", () => {
	const people = [
		{ id: "1", username: "user-1" },
		{ id: "2", username: "user-2" },
	];
	const attendances = async (db: Database) =>
		(await db.select().from(groupMembers))
			.filter((m) => m.roundId.endsWith("2026-01-05T00:00:00.000Z"))
			.map((m) => m.attendance);

	async function checkedInDb() {
		const db = createTestDb();
		mockDiscord();
		const longAgo = new Date("2026-01-05T00:00:00Z");
		await saveRound(db, ROLE, [people], ["thread"], longAgo);
		await runCheckIn(db, ENV, { role: ROLE, force: true });
		return db;
	}

	test("새로 매칭하기 전에 지난 회차의 반응을 읽어 저장한다", async () => {
		const db = await checkedInDb();
		const calls = mockDiscord({ metUserId: "1" });

		await runMatch(db, ENV, { role: ROLE, force: true });

		expect(await attendances(db)).toEqual(["met", "none"]);
		const lastRead = calls.findLastIndex((c) => c.url.includes("/reactions/"));
		const firstThread = calls.findIndex((c) => c.url.endsWith("/threads"));
		expect(lastRead).toBeLessThan(firstThread);
	});

	test("반응을 읽지 못해도 매칭하고, 다음 매칭 때 다시 읽는다", async () => {
		const db = await checkedInDb();

		mockDiscord({ failing: "/thread/" });
		const result = await runMatch(db, ENV, { role: ROLE, force: true });
		expect(result.unannounced).toEqual([]);
		expect(await attendances(db)).toEqual([null, null]);

		mockDiscord({ metUserId: "2" });
		await runMatch(db, ENV, { role: ROLE, force: true });
		expect(await attendances(db)).toEqual(["none", "met"]);
	});

	test("dry run은 반응을 읽지 않는다", async () => {
		const db = await checkedInDb();
		mockDiscord({ metUserId: "1" });

		await runMatch(db, ENV, { role: ROLE, dryRun: true });

		expect(await attendances(db)).toEqual([null, null]);
	});
});
