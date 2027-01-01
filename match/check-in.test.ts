import { describe, expect, mock, test } from "bun:test";
import { readAttendance, sendCheckIn } from "./check-in.ts";

const GROUP = {
	roundId: "coffee:1",
	position: 0,
	threadId: "thread",
	messageId: "message",
	memberIds: ["1", "2", "3"],
};

/** 요청을 차례로 기록하고, 요청마다 respond가 준 응답을 돌려준다 */
function mockDiscord(respond: (method: string, path: string) => Response) {
	const calls: { method: string; path: string; body?: string }[] = [];
	globalThis.fetch = mock(
		async (url: string | URL | Request, options?: RequestInit) => {
			const method = options?.method ?? "GET";
			const path = url.toString().split("/api/v10")[1];
			calls.push({ method, path, body: options?.body as string });
			return respond(method, path);
		},
	) as unknown as typeof fetch;
	return calls;
}

/**
 * 답별 투표자로 투표 결과 API를 흉내 낸다.
 * Discord가 정하는 answer_id에 기대지 않는지 보려고 1부터가 아닌 ID를 준다
 */
function mockPoll(votes: Record<string, string[]>) {
	const emojis = ["✅", "⏳", "🙏", "👋"];
	return mockDiscord((_, path) => {
		if (path.endsWith("/messages/message")) {
			const answers = emojis.map((name, i) => ({
				answer_id: 11 + i,
				poll_media: { text: name, emoji: { name } },
			}));
			return Response.json({ poll: { answers } });
		}
		const answerId = Number(path.match(/answers\/(\d+)/)![1]);
		const users = (votes[emojis[answerId - 11]] ?? []).map((id) => ({ id }));
		return Response.json({ users });
	});
}

describe("sendCheckIn", () => {
	test("조원을 멘션하고 하나만 고르는 투표를 보낸 뒤 메시지 ID를 돌려준다", async () => {
		const calls = mockDiscord(() => Response.json({ id: "new-message" }));

		expect(await sendCheckIn("token", GROUP)).toBe("new-message");

		expect(calls).toHaveLength(1);
		expect(calls[0].path).toBe("/channels/thread/messages");
		const { content, poll } = JSON.parse(calls[0].body!);
		expect(content).toContain("<@1> <@2> <@3>");
		expect(poll.allow_multiselect).toBe(false);
		expect(poll.duration).toBe(7 * 24);
		expect(
			poll.answers.map(
				(a: { poll_media: { emoji: { name: string } } }) =>
					a.poll_media.emoji.name,
			),
		).toEqual(["✅", "⏳", "🙏", "👋"]);
	});

	test("전송이 실패하면 오류를 던진다", async () => {
		mockDiscord(() => new Response(null, { status: 403 }));

		await expect(sendCheckIn("token", GROUP)).rejects.toThrow("403");
	});
});

describe("readAttendance", () => {
	const read = async () =>
		Object.fromEntries(await readAttendance("token", GROUP));

	test("고른 답으로 참여 결과를 정하고, 투표하지 않은 조원은 none으로 센다", async () => {
		mockPoll({ "✅": ["1"], "👋": ["2"] });

		expect(await read()).toEqual({ 1: "met", 2: "left", 3: "none" });
	});

	test("조원이 아닌 사람의 표는 무시한다", async () => {
		mockPoll({ "✅": ["stranger"] });

		expect(await read()).toEqual({ 1: "none", 2: "none", 3: "none" });
	});

	test("요청 제한에 걸리면 기다렸다가 같은 답의 투표자를 다시 조회한다", async () => {
		let limited = false;
		const calls = mockDiscord((_, path) => {
			if (path.endsWith("/messages/message")) {
				const answers = [
					{ answer_id: 1, poll_media: { emoji: { name: "🙏" } } },
				];
				return Response.json({ poll: { answers } });
			}
			if (!limited) {
				limited = true;
				return Response.json({ retry_after: 0.01 }, { status: 429 });
			}
			return Response.json({ users: [{ id: "3" }] });
		});

		expect((await read())[3]).toBe("excused");
		expect(calls.filter((c) => c.path.includes("/answers/1"))).toHaveLength(2);
	});

	test("투표가 없는 메시지면 오류를 던진다", async () => {
		mockDiscord(() => Response.json({ content: "안녕하세요" }));

		await expect(read()).rejects.toThrow("투표를 찾지 못했습니다");
	});
});
