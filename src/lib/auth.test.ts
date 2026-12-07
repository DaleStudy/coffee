import { describe, expect, test } from "bun:test";
import { hasBotToken } from "./auth.ts";

function request(authorization?: string): Request {
	return new Request("https://coffee.dalestudy.com/api/match", {
		method: "POST",
		headers: authorization ? { Authorization: authorization } : {},
	});
}

describe("hasBotToken", () => {
	test("봇 토큰을 Bearer로 보낸 요청만 통과시킨다", async () => {
		expect(await hasBotToken(request("Bearer secret"), "secret")).toBe(true);
	});

	test("토큰이 다르거나 없으면 막는다", async () => {
		expect(await hasBotToken(request("Bearer wrong"), "secret")).toBe(false);
		expect(await hasBotToken(request("secret"), "secret")).toBe(false);
		expect(await hasBotToken(request(), "secret")).toBe(false);
	});

	test("봇 토큰이 설정되지 않은 배포에서는 모두 막는다", async () => {
		expect(await hasBotToken(request("Bearer undefined"), undefined)).toBe(
			false,
		);
		expect(await hasBotToken(request("Bearer "), "")).toBe(false);
	});
});
