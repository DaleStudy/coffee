import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { APIMessageComponentInteraction } from "discord-api-types/v10";
import type { Database } from "../src/db/index.ts";
import { groupMembers } from "../src/db/schema.ts";
import { handleComponent } from "../src/lib/discord/handlers.ts";
import { saveRound } from "./store.ts";
import { createTestDb } from "./testing.ts";

const ENV = { DISCORD_BOT_TOKEN: "test-token", DISCORD_SERVER_ID: "server" };
const ROLE_ID = "1482772179656376340"; // data/roles.json 의 coffee-test

let db: Database;
let calls: { method?: string; url: string }[];

function mockDiscord(status = 204) {
	calls = [];
	globalThis.fetch = mock(
		async (url: string | URL | Request, options?: RequestInit) => {
			calls.push({ method: options?.method, url: url.toString() });
			return new Response(null, { status });
		},
	) as unknown as typeof fetch;
}

async function click(customId: string, userId = "1", threadId = "thread-1") {
	const interaction = {
		data: { custom_id: customId },
		channel: { id: threadId },
		member: { user: { id: userId } },
	} as unknown as APIMessageComponentInteraction;
	const response = await handleComponent(interaction, db, ENV);
	const { data } = (await response.json()) as {
		data: { content: string; flags: number };
	};
	expect(data.flags).toBe(64); // 누른 사람에게만 보인다
	return data.content;
}

async function attendances() {
	const rows = await db.select().from(groupMembers);
	return Object.fromEntries(rows.map((r) => [r.userId, r.attendance]));
}

beforeEach(async () => {
	db = createTestDb();
	mockDiscord();
	const people = (...ids: string[]) =>
		ids.map((id) => ({ id, username: `user-${id}` }));
	await saveRound(
		db,
		"coffee-test",
		[people("1", "2"), people("3", "4")],
		["thread-1", "thread-2"],
	);
});

describe("handleComponent", () => {
	test("누른 조원의 참여 결과만 저장한다", async () => {
		expect(await click("attendance:met")).toContain("✅");

		expect(await attendances()).toEqual({
			1: "met",
			2: null,
			3: null,
			4: null,
		});
		expect(calls).toHaveLength(0);
	});

	test("다시 누르면 응답이 바뀐다", async () => {
		await click("attendance:later");
		await click("attendance:met");

		expect((await attendances())[1]).toBe("met");
	});

	test("다른 조의 사람은 응답할 수 없다", async () => {
		expect(await click("attendance:left", "3")).toContain("조원만");

		expect((await attendances())[3]).toBeNull();
		expect(calls).toHaveLength(0);
	});

	test("그만할래요를 누르면 그 회차의 역할을 뺀다", async () => {
		expect(await click("attendance:left")).toContain("/coffee join");

		expect((await attendances())[1]).toBe("left");
		expect(calls).toEqual([
			{
				method: "DELETE",
				url: expect.stringContaining(`/members/1/roles/${ROLE_ID}`),
			},
		]);
	});

	test("역할을 빼지 못하면 다시 눌러 달라고 알린다", async () => {
		mockDiscord(403);

		expect(await click("attendance:left")).toContain("다시 눌러 주세요");
	});

	test("모르는 버튼은 저장하지 않는다", async () => {
		expect(await click("other")).toContain("알 수 없는 버튼");

		expect((await attendances())[1]).toBeNull();
	});
});
