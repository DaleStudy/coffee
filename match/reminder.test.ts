import { describe, expect, mock, test } from "bun:test";
import { sendReminders } from "./reminder.ts";
import type { MatchRecord } from "./types.ts";

const TEST_BOT_TOKEN = "test-bot-token";
const BOT_MESSAGE = { author: { bot: true } };
const MEMBER_MESSAGE = { author: {} };

/**
 * 쓰레드별 메시지 목록으로 Discord API를 흉내 내고, 전송된 리마인드를 모은다
 */
function mockDiscord(messagesByThread: Record<string, unknown[] | number>) {
	const sent: { threadId: string; content: string }[] = [];

	globalThis.fetch = mock(
		async (url: string | URL | Request, options?: RequestInit) => {
			const threadId = url.toString().match(/channels\/([^/]+)\/messages/)![1];

			if (options?.method === "POST") {
				const { content } = JSON.parse(options.body as string);
				sent.push({ threadId, content });
				return new Response(null, { status: 200 });
			}

			const messages = messagesByThread[threadId];
			if (typeof messages === "number") {
				return new Response(null, { status: messages });
			}
			return new Response(JSON.stringify(messages), { status: 200 });
		},
	) as unknown as typeof fetch;

	return sent;
}

describe("sendReminders", () => {
	test("봇의 첫 안내만 있는 쓰레드에 조원을 멘션해 리마인드를 보낸다", async () => {
		const sent = mockDiscord({ "thread-1": [BOT_MESSAGE] });
		const record: MatchRecord = {
			date: "2026-12-07",
			pairs: [["1", "2", "3"]],
			threads: ["thread-1"],
		};

		const count = await sendReminders(TEST_BOT_TOKEN, record);

		expect(count).toBe(1);
		expect(sent).toHaveLength(1);
		expect(sent[0].threadId).toBe("thread-1");
		expect(sent[0].content).toContain("<@1> <@2> <@3>");
		expect(sent[0].content).toContain("https://schedule.dalestudy.com");
	});

	test("조원이 메시지를 남긴 쓰레드에는 보내지 않는다", async () => {
		const sent = mockDiscord({
			"thread-1": [MEMBER_MESSAGE, BOT_MESSAGE],
			"thread-2": [MEMBER_MESSAGE],
		});
		const record: MatchRecord = {
			date: "2026-12-07",
			pairs: [
				["1", "2"],
				["3", "4"],
			],
			threads: ["thread-1", "thread-2"],
		};

		const count = await sendReminders(TEST_BOT_TOKEN, record);

		expect(count).toBe(0);
		expect(sent).toHaveLength(0);
	});

	test("이미 리마인드를 보낸 쓰레드에는 다시 보내지 않는다", async () => {
		const sent = mockDiscord({ "thread-1": [BOT_MESSAGE, BOT_MESSAGE] });
		const record: MatchRecord = {
			date: "2026-12-07",
			pairs: [["1", "2"]],
			threads: ["thread-1"],
		};

		const count = await sendReminders(TEST_BOT_TOKEN, record);

		expect(count).toBe(0);
		expect(sent).toHaveLength(0);
	});

	test("메시지가 하나도 조회되지 않는 쓰레드에는 보내지 않는다", async () => {
		// 봇에 메시지 기록 보기 권한이 없을 때의 응답
		const sent = mockDiscord({ "thread-1": [] });
		const record: MatchRecord = {
			date: "2026-12-07",
			pairs: [["1", "2"]],
			threads: ["thread-1"],
		};

		const count = await sendReminders(TEST_BOT_TOKEN, record);

		expect(count).toBe(0);
		expect(sent).toHaveLength(0);
	});

	test("쓰레드를 만들지 못한 조는 건너뛰고 조원 순서를 맞춘다", async () => {
		const sent = mockDiscord({ "thread-2": [BOT_MESSAGE] });
		const record: MatchRecord = {
			date: "2026-12-07",
			pairs: [
				["1", "2"],
				["3", "4"],
			],
			threads: [null, "thread-2"],
		};

		const count = await sendReminders(TEST_BOT_TOKEN, record);

		expect(count).toBe(1);
		expect(sent[0].threadId).toBe("thread-2");
		expect(sent[0].content).toContain("<@3> <@4>");
	});

	test("한 쓰레드의 메시지 조회가 실패해도 나머지는 계속 진행된다", async () => {
		const sent = mockDiscord({ "thread-1": 404, "thread-2": [BOT_MESSAGE] });
		const record: MatchRecord = {
			date: "2026-12-07",
			pairs: [
				["1", "2"],
				["3", "4"],
			],
			threads: ["thread-1", "thread-2"],
		};

		const count = await sendReminders(TEST_BOT_TOKEN, record);

		expect(count).toBe(1);
		expect(sent[0].threadId).toBe("thread-2");
	});

	test("쓰레드 기록이 없는 지난 회차에는 아무것도 보내지 않는다", async () => {
		const sent = mockDiscord({});
		const record: MatchRecord = { date: "2026-11-23", pairs: [["1", "2"]] };

		const count = await sendReminders(TEST_BOT_TOKEN, record);

		expect(count).toBe(0);
		expect(sent).toHaveLength(0);
	});
});
