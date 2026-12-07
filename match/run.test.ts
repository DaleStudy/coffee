import { describe, expect, mock, test } from "bun:test";
import { runMatch, runRemind } from "./run.ts";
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
function mockDiscord({ threadStatus = 200 } = {}) {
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
