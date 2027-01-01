import { describe, expect, mock, test } from "bun:test";
import { addReactions, readAttendance, sendCheckIn } from "./check-in.ts";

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
			const path = decodeURIComponent(url.toString().split("/api/v10")[1]);
			calls.push({ method, path, body: options?.body as string });
			return respond(method, path);
		},
	) as unknown as typeof fetch;
	return calls;
}

/** 이모지별로 누른 사람을 정해 반응 조회 API를 흉내 낸다. 봇은 모든 이모지를 미리 달아 두었다 */
function mockReactions(
	normal: Record<string, string[]>,
	burst: Record<string, string[]> = {},
) {
	return mockDiscord((_, path) => {
		if (path.endsWith("/messages/message")) {
			const reactions = ["✅", "⏳", "🙏", "👋"].map((name) => ({
				emoji: { name },
				me: true,
				count_details: {
					normal: 1 + (normal[name]?.length ?? 0),
					burst: burst[name]?.length ?? 0,
				},
			}));
			return Response.json({ reactions });
		}
		const [, emoji, type] = path.match(/reactions\/(.+)\?type=(\d)/)!;
		const users = type === "1" ? burst[emoji] : ["bot", ...normal[emoji]];
		return Response.json(users.map((id) => ({ id })));
	});
}

describe("sendCheckIn", () => {
	test("조원을 멘션해 보내고 메시지 ID를 돌려준다", async () => {
		const calls = mockDiscord(() => Response.json({ id: "new-message" }));

		expect(await sendCheckIn("token", GROUP)).toBe("new-message");

		expect(calls).toHaveLength(1);
		expect(calls[0].path).toBe("/channels/thread/messages");
		const { content } = JSON.parse(calls[0].body!);
		expect(content).toContain("<@1> <@2> <@3>");
		expect(content).toContain("👋 커피챗을 그만할래요");
	});
});

describe("addReactions", () => {
	test("이모지 네 개를 순서대로 단다", async () => {
		const calls = mockDiscord(() => new Response(null, { status: 204 }));

		await addReactions("token", "thread", "message");

		expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(
			["✅", "⏳", "🙏", "👋"].map(
				(e) => `PUT /channels/thread/messages/message/reactions/${e}/@me`,
			),
		);
	});

	test("요청 제한에 걸리면 기다렸다가 같은 이모지를 다시 단다", async () => {
		let limited = false;
		const calls = mockDiscord((_, path) => {
			if (path.includes("⏳") && !limited) {
				limited = true;
				return Response.json({ retry_after: 0.01 }, { status: 429 });
			}
			return new Response(null, { status: 204 });
		});

		await addReactions("token", "thread", "message");

		expect(calls.filter((c) => c.path.includes("⏳"))).toHaveLength(2);
		expect(calls).toHaveLength(5);
	});

	test("권한이 없으면 오류를 던진다", async () => {
		mockDiscord(() => new Response(null, { status: 403 }));

		expect(addReactions("token", "thread", "message")).rejects.toThrow("403");
	});
});

describe("readAttendance", () => {
	const read = async () =>
		Object.fromEntries(await readAttendance("token", GROUP));

	test("누른 이모지로 참여 결과를 정하고, 누르지 않은 조원은 none으로 센다", async () => {
		mockReactions({ "✅": ["1"], "🙏": ["2"] });

		expect(await read()).toEqual({ 1: "met", 2: "excused", 3: "none" });
	});

	test("여러 개를 누르면 👋 > ✅ > 🙏 > ⏳ 순으로 하나만 센다", async () => {
		mockReactions({
			"⏳": ["1", "2", "3"],
			"🙏": ["1", "2", "3"],
			"✅": ["1", "2"],
			"👋": ["1"],
		});

		expect(await read()).toEqual({ 1: "left", 2: "met", 3: "excused" });
	});

	test("조원이 아닌 사람의 반응은 무시한다", async () => {
		mockReactions({ "✅": ["stranger"] });

		expect(await read()).toEqual({ 1: "none", 2: "none", 3: "none" });
	});

	test("슈퍼 반응도 센다", async () => {
		mockReactions({}, { "✅": ["1"] });

		expect((await read())[1]).toBe("met");
	});

	test("봇이 미리 단 것뿐이면 누른 사람을 조회하지 않는다", async () => {
		const calls = mockReactions({});

		await read();

		expect(calls).toHaveLength(1);
	});
});
