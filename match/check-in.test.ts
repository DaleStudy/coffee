import { describe, expect, mock, test } from "bun:test";
import { ATTENDANCES } from "../src/db/schema.ts";
import { parseAttendance, sendCheckIn } from "./check-in.ts";

const GROUP = { position: 0, threadId: "thread-1", memberIds: ["1", "2"] };

function mockDiscord(status = 200) {
	const requests: { url: string; body: string }[] = [];
	globalThis.fetch = mock(
		async (url: string | URL | Request, options?: RequestInit) => {
			requests.push({ url: url.toString(), body: options?.body as string });
			return new Response(null, { status });
		},
	) as unknown as typeof fetch;
	return requests;
}

describe("sendCheckIn", () => {
	test("조원을 멘션하고 참여 결과마다 버튼을 단다", async () => {
		const requests = mockDiscord();

		await sendCheckIn("token", GROUP);

		expect(requests).toHaveLength(1);
		expect(requests[0].url).toEndWith("/channels/thread-1/messages");
		const { content, components } = JSON.parse(requests[0].body);
		expect(content).toContain("<@1> <@2>");
		const customIds = components[0].components.map(
			(button: { custom_id: string }) => button.custom_id,
		);
		expect(customIds.map(parseAttendance)).toEqual([...ATTENDANCES]);
	});

	test("전송이 실패하면 오류를 던진다", async () => {
		mockDiscord(403);

		await expect(sendCheckIn("token", GROUP)).rejects.toThrow("403");
	});
});

describe("parseAttendance", () => {
	test("확인 메시지의 버튼이 아니면 undefined", () => {
		expect(parseAttendance("met")).toBeUndefined();
		expect(parseAttendance("attendance:none")).toBeUndefined();
		expect(parseAttendance("attendance:")).toBeUndefined();
	});
});
