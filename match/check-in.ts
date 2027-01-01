import type { Attendance } from "../src/db/schema.ts";
import { CHECK_IN_LEAD_DAYS } from "./schedule.ts";
import type { CheckInGroup } from "./types.ts";
import { DISCORD_API_BASE } from "./webhook.ts";

const MAX_ATTEMPTS = 5;

// 투표의 답. 이 순서대로 보인다. 결과를 읽을 때는 이모지로 답을 찾는다
const ANSWERS: {
	attendance: Exclude<Attendance, "none">;
	emoji: string;
	text: string;
}[] = [
	{ attendance: "met", emoji: "✅", text: "했어요" },
	{ attendance: "later", emoji: "⏳", text: "이번 주에 할게요" },
	{
		attendance: "excused",
		emoji: "🙏",
		text: "사정이 있어서 이번엔 못 했어요 (다음에도 참여할게요)",
	},
	{ attendance: "left", emoji: "👋", text: "커피챗을 그만할래요" },
];

interface PollAnswer {
	answer_id: number;
	poll_media: { emoji?: { name?: string } };
}

/**
 * Discord API를 부른다. 투표자를 잇달아 조회하면 요청 제한에 걸리므로, 429면 알려 준 만큼 기다렸다가 다시 부른다
 */
async function callDiscord(
	botToken: string,
	path: string,
	{ method = "GET", body }: { method?: string; body?: object } = {},
) {
	for (let attempt = 1; ; attempt++) {
		const res = await fetch(`${DISCORD_API_BASE}${path}`, {
			method,
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bot ${botToken}`,
			},
			body: body && JSON.stringify(body),
		});
		if (res.ok) return res;
		if (res.status !== 429 || attempt === MAX_ATTEMPTS) {
			throw new Error(
				`${method} ${path} 실패: ${res.status} ${await res.text()}`,
			);
		}
		const { retry_after } = (await res.json()) as { retry_after: number };
		await new Promise((resolve) => setTimeout(resolve, retry_after * 1000));
	}
}

/**
 * 조별 쓰레드에 한 사람이 하나만 고르는 투표를 보내고 메시지 ID를 돌려준다.
 * 투표는 다음 매칭 때까지 열어 둔다
 */
export async function sendCheckIn(
	botToken: string,
	{ threadId, memberIds }: CheckInGroup,
): Promise<string> {
	const mentions = memberIds.map((id) => `<@${id}>`).join(" ");
	const res = await callDiscord(botToken, `/channels/${threadId}/messages`, {
		method: "POST",
		body: {
			content: `${mentions}\n커피챗은 어떻게 됐는지 아래 투표로 알려 주세요 ☕`,
			poll: {
				question: { text: "커피챗은 하셨나요?" },
				answers: ANSWERS.map(({ emoji, text }) => ({
					poll_media: { text, emoji: { name: emoji } },
				})),
				duration: CHECK_IN_LEAD_DAYS * 24,
				allow_multiselect: false,
			},
		},
	});
	const message = (await res.json()) as { id: string };
	return message.id;
}

/**
 * 확인 메시지의 투표 결과를 읽어 조원별 참여 결과를 돌려준다.
 * 조원이 아닌 사람의 표는 무시하고, 투표하지 않은 조원은 none으로 센다
 */
export async function readAttendance(
	botToken: string,
	{ threadId, messageId, memberIds }: CheckInGroup,
): Promise<Map<string, Attendance>> {
	const message = await callDiscord(
		botToken,
		`/channels/${threadId}/messages/${messageId}`,
	);
	const { poll } = (await message.json()) as {
		poll?: { answers: PollAnswer[] };
	};
	if (!poll) {
		throw new Error(`확인 메시지 ${messageId}에서 투표를 찾지 못했습니다.`);
	}

	const attendance = new Map<string, Attendance>(
		memberIds.map((id) => [id, "none"]),
	);
	for (const { answer_id, poll_media } of poll.answers) {
		const answer = ANSWERS.find((a) => a.emoji === poll_media.emoji?.name);
		if (!answer) continue;

		const res = await callDiscord(
			botToken,
			`/channels/${threadId}/polls/${messageId}/answers/${answer_id}?limit=100`,
		);
		const { users } = (await res.json()) as { users: { id: string }[] };
		for (const { id } of users) {
			if (attendance.has(id)) attendance.set(id, answer.attendance);
		}
	}
	return attendance;
}
