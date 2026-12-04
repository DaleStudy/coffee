import { describe, expect, mock, test } from "bun:test";
import type { Participant } from "./types.ts";
import { createGroupThreads } from "./webhook.ts";

const TEST_CHANNEL_ID = "123456789";
const TEST_BOT_TOKEN = "test-bot-token";

function mockChannelType(type: number) {
	return (urlStr: string) => {
		if (urlStr.endsWith(`/channels/${TEST_CHANNEL_ID}`)) {
			return new Response(JSON.stringify({ type }), { status: 200 });
		}
		return null;
	};
}

describe("createGroupThreads", () => {
	describe("텍스트 채널", () => {
		const checkChannelType = mockChannelType(0);

		test("각 그룹마다 쓰레드를 생성하고 초기 메시지를 보낸다", async () => {
			const calls: { url: string; body: string }[] = [];

			globalThis.fetch = mock(
				async (url: string | URL | Request, options: RequestInit) => {
					const urlStr = url.toString();
					const channelRes = checkChannelType(urlStr);
					if (channelRes) return channelRes;

					calls.push({ url: urlStr, body: options.body as string });

					if (urlStr.endsWith("/threads")) {
						return new Response(
							JSON.stringify({ id: `thread-${calls.length}` }),
							{ status: 200 },
						);
					}
					return new Response(null, { status: 200 });
				},
			) as unknown as typeof fetch;

			const groups: Participant[][] = [
				[
					{ id: "1", username: "Alice" },
					{ id: "2", username: "Bob" },
				],
				[
					{ id: "3", username: "Charlie" },
					{ id: "4", username: "Diana" },
				],
			];

			await createGroupThreads(
				TEST_CHANNEL_ID,
				TEST_BOT_TOKEN,
				groups,
				"커피챗",
			);

			expect(calls.length).toBe(4);

			// 첫 번째 그룹: 쓰레드 생성
			expect(calls[0].url).toContain(`/channels/${TEST_CHANNEL_ID}/threads`);
			const thread1Body = JSON.parse(calls[0].body);
			expect(thread1Body.name).toBe("☕ 커피챗 1조");
			expect(thread1Body.type).toBe(11);
			expect(thread1Body.auto_archive_duration).toBe(10080);

			// 첫 번째 그룹: 초기 메시지
			expect(calls[1].url).toContain("/channels/thread-1/messages");
			const msg1Body = JSON.parse(calls[1].body);
			expect(msg1Body.content).toContain("<@1>");
			expect(msg1Body.content).toContain("<@2>");
			expect(msg1Body.content).toContain("https://schedule.dalestudy.com");

			// 두 번째 그룹: 쓰레드 생성
			expect(calls[2].url).toContain(`/channels/${TEST_CHANNEL_ID}/threads`);
			const thread2Body = JSON.parse(calls[2].body);
			expect(thread2Body.name).toBe("☕ 커피챗 2조");

			// 두 번째 그룹: 초기 메시지
			expect(calls[3].url).toContain("/channels/thread-3/messages");
		});

		test("쓰레드 이름이 100자를 초과하면 잘린다", async () => {
			let capturedBody: string | undefined;

			globalThis.fetch = mock(
				async (url: string | URL | Request, options: RequestInit) => {
					const urlStr = url.toString();
					const channelRes = checkChannelType(urlStr);
					if (channelRes) return channelRes;

					if (urlStr.endsWith("/threads")) {
						capturedBody = options.body as string;
						return new Response(JSON.stringify({ id: "thread-1" }), {
							status: 200,
						});
					}
					return new Response(null, { status: 200 });
				},
			) as unknown as typeof fetch;

			const groups: Participant[][] = [
				[
					{ id: "1", username: "A" },
					{ id: "2", username: "B" },
				],
			];

			const longName = "가".repeat(98);
			await createGroupThreads(
				TEST_CHANNEL_ID,
				TEST_BOT_TOKEN,
				groups,
				longName,
			);

			expect(capturedBody).toBeDefined();
			const parsed = JSON.parse(capturedBody!);
			expect(parsed.name.length).toBeLessThanOrEqual(100);
			expect(parsed.name).toEndWith("...");
		});

		test("하나의 쓰레드 생성이 실패해도 나머지는 계속 진행된다", async () => {
			let callCount = 0;
			const threadCalls: string[] = [];

			globalThis.fetch = mock(
				async (url: string | URL | Request, _options: RequestInit) => {
					const urlStr = url.toString();
					const channelRes = checkChannelType(urlStr);
					if (channelRes) return channelRes;

					callCount++;

					if (urlStr.endsWith("/threads")) {
						threadCalls.push(urlStr);
						if (threadCalls.length === 1) {
							return new Response(null, { status: 403 });
						}
						return new Response(JSON.stringify({ id: "thread-ok" }), {
							status: 200,
						});
					}
					return new Response(null, { status: 200 });
				},
			) as unknown as typeof fetch;

			const groups: Participant[][] = [
				[
					{ id: "1", username: "A" },
					{ id: "2", username: "B" },
				],
				[
					{ id: "3", username: "C" },
					{ id: "4", username: "D" },
				],
			];

			const threadIds = await createGroupThreads(
				TEST_CHANNEL_ID,
				TEST_BOT_TOKEN,
				groups,
				"커피챗",
			);

			expect(threadCalls.length).toBe(2);
			// 첫 번째 실패(쓰레드만) + 두 번째 성공(쓰레드+메시지) = 3회
			expect(callCount).toBe(3);
			// 실패한 조는 null, 성공한 조는 쓰레드 ID
			expect(threadIds).toEqual([null, "thread-ok"]);
		});

		test("초기 메시지 전송이 실패한 조는 발표하지 못한 것으로 본다", async () => {
			globalThis.fetch = mock(
				async (url: string | URL | Request, _options: RequestInit) => {
					const urlStr = url.toString();
					const channelRes = checkChannelType(urlStr);
					if (channelRes) return channelRes;

					if (urlStr.endsWith("/threads")) {
						return new Response(JSON.stringify({ id: "thread-1" }), {
							status: 200,
						});
					}
					return new Response(null, { status: 403 });
				},
			) as unknown as typeof fetch;

			const groups: Participant[][] = [
				[
					{ id: "1", username: "A" },
					{ id: "2", username: "B" },
				],
			];

			const threadIds = await createGroupThreads(
				TEST_CHANNEL_ID,
				TEST_BOT_TOKEN,
				groups,
				"커피챗",
			);

			expect(threadIds).toEqual([null]);
		});

		test("초기 메시지에 모든 멤버가 멘션된다", async () => {
			let capturedMessageBody: string | undefined;

			globalThis.fetch = mock(
				async (url: string | URL | Request, options: RequestInit) => {
					const urlStr = url.toString();
					const channelRes = checkChannelType(urlStr);
					if (channelRes) return channelRes;

					if (urlStr.endsWith("/threads")) {
						return new Response(JSON.stringify({ id: "thread-1" }), {
							status: 200,
						});
					}
					capturedMessageBody = options.body as string;
					return new Response(null, { status: 200 });
				},
			) as unknown as typeof fetch;

			const groups: Participant[][] = [
				[
					{ id: "10", username: "X" },
					{ id: "20", username: "Y" },
					{ id: "30", username: "Z" },
				],
			];

			await createGroupThreads(
				TEST_CHANNEL_ID,
				TEST_BOT_TOKEN,
				groups,
				"커피챗",
			);

			expect(capturedMessageBody).toBeDefined();
			const parsed = JSON.parse(capturedMessageBody!);
			expect(parsed.content).toContain("<@10>");
			expect(parsed.content).toContain("<@20>");
			expect(parsed.content).toContain("<@30>");
		});
	});

	describe("포럼 채널", () => {
		const checkChannelType = mockChannelType(15);

		test("각 그룹마다 메시지를 포함한 포스트를 생성한다", async () => {
			const calls: { url: string; body: string }[] = [];

			globalThis.fetch = mock(
				async (url: string | URL | Request, options: RequestInit) => {
					const urlStr = url.toString();
					const channelRes = checkChannelType(urlStr);
					if (channelRes) return channelRes;

					calls.push({ url: urlStr, body: options.body as string });
					if (urlStr.endsWith("/threads")) {
						return new Response(
							JSON.stringify({
								id: `thread-${calls.length}`,
							}),
							{ status: 200 },
						);
					}
					return new Response(null, { status: 200 });
				},
			) as unknown as typeof fetch;

			const groups: Participant[][] = [
				[
					{ id: "1", username: "Alice" },
					{ id: "2", username: "Bob" },
				],
				[
					{ id: "3", username: "Charlie" },
					{ id: "4", username: "Diana" },
				],
			];

			const threadIds = await createGroupThreads(
				TEST_CHANNEL_ID,
				TEST_BOT_TOKEN,
				groups,
				"커피챗",
			);

			// 포럼 채널: 그룹당 1회 API 호출 (메시지 포함)
			expect(calls.length).toBe(2);
			expect(threadIds).toEqual(["thread-1", "thread-2"]);

			// 첫 번째 포스트
			expect(calls[0].url).toContain(`/channels/${TEST_CHANNEL_ID}/threads`);
			const post1Body = JSON.parse(calls[0].body);
			expect(post1Body.name).toBe("☕ 커피챗 1조");
			expect(post1Body.type).toBeUndefined();
			expect(post1Body.auto_archive_duration).toBe(10080);
			expect(post1Body.message.content).toContain("<@1>");
			expect(post1Body.message.content).toContain("<@2>");

			// 두 번째 포스트
			const post2Body = JSON.parse(calls[1].body);
			expect(post2Body.name).toBe("☕ 커피챗 2조");
			expect(post2Body.message.content).toContain("<@3>");
			expect(post2Body.message.content).toContain("<@4>");
		});

		test("하나의 포스트 생성이 실패해도 나머지는 계속 진행된다", async () => {
			const threadCalls: string[] = [];

			globalThis.fetch = mock(
				async (url: string | URL | Request, _options: RequestInit) => {
					const urlStr = url.toString();
					const channelRes = checkChannelType(urlStr);
					if (channelRes) return channelRes;

					if (urlStr.endsWith("/threads")) {
						threadCalls.push(urlStr);
						if (threadCalls.length === 1) {
							return new Response(null, { status: 403 });
						}
						return new Response(JSON.stringify({ id: "thread-ok" }), {
							status: 200,
						});
					}
					return new Response(null, { status: 200 });
				},
			) as unknown as typeof fetch;

			const groups: Participant[][] = [
				[
					{ id: "1", username: "A" },
					{ id: "2", username: "B" },
				],
				[
					{ id: "3", username: "C" },
					{ id: "4", username: "D" },
				],
			];

			await createGroupThreads(
				TEST_CHANNEL_ID,
				TEST_BOT_TOKEN,
				groups,
				"커피챗",
			);

			expect(threadCalls.length).toBe(2);
		});

		test("포스트 이름이 100자를 초과하면 잘린다", async () => {
			let capturedBody: string | undefined;

			globalThis.fetch = mock(
				async (url: string | URL | Request, options: RequestInit) => {
					const urlStr = url.toString();
					const channelRes = checkChannelType(urlStr);
					if (channelRes) return channelRes;

					if (urlStr.endsWith("/threads")) {
						capturedBody = options.body as string;
						return new Response(JSON.stringify({ id: "thread-1" }), {
							status: 200,
						});
					}
					return new Response(null, { status: 200 });
				},
			) as unknown as typeof fetch;

			const groups: Participant[][] = [
				[
					{ id: "1", username: "A" },
					{ id: "2", username: "B" },
				],
			];

			const longName = "가".repeat(98);
			await createGroupThreads(
				TEST_CHANNEL_ID,
				TEST_BOT_TOKEN,
				groups,
				longName,
			);

			expect(capturedBody).toBeDefined();
			const parsed = JSON.parse(capturedBody!);
			expect(parsed.name.length).toBeLessThanOrEqual(100);
			expect(parsed.name).toEndWith("...");
		});
	});
});
