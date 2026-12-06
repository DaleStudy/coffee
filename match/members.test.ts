import { describe, expect, mock, test } from "bun:test";
import { fetchGuildMembers, selectParticipants } from "./members.ts";

function member(id: string, roles: string[] = [], bot = false) {
	return { user: { id, username: `user-${id}`, bot }, roles };
}

describe("fetchGuildMembers", () => {
	test("1000명씩 끝까지 이어서 가져온다", async () => {
		const firstPage = Array.from({ length: 1000 }, (_, i) =>
			member(String(i + 1)),
		);
		const urls: string[] = [];

		globalThis.fetch = mock(async (url: string | URL | Request) => {
			urls.push(url.toString());
			const page = urls.length === 1 ? firstPage : [member("1001")];
			return new Response(JSON.stringify(page), { status: 200 });
		}) as unknown as typeof fetch;

		const members = await fetchGuildMembers("server", "token");

		expect(members).toHaveLength(1001);
		expect(urls).toHaveLength(2);
		expect(urls[0]).toContain("/guilds/server/members?limit=1000&after=0");
		expect(urls[1]).toContain("after=1000");
	});

	test("조회에 실패하면 오류를 던진다", async () => {
		globalThis.fetch = mock(
			async () => new Response("Missing Access", { status: 403 }),
		) as unknown as typeof fetch;

		expect(fetchGuildMembers("server", "token")).rejects.toThrow("403");
	});
});

describe("selectParticipants", () => {
	test("역할을 가진 사람만 고르고 봇은 뺀다", () => {
		const members = [
			member("1", ["coffee"]),
			member("2", ["other"]),
			member("3", ["coffee", "other"]),
			member("4", ["coffee"], true),
		];

		expect(selectParticipants(members, "coffee")).toEqual([
			{ id: "1", username: "user-1" },
			{ id: "3", username: "user-3" },
		]);
	});
});
