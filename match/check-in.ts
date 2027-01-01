import type { Attendance } from "../src/db/schema.ts";
import type { CheckInGroup } from "./types.ts";
import { DISCORD_API_BASE } from "./webhook.ts";

type Answer = Exclude<Attendance, "none">;

const MAX_ATTEMPTS = 5;

const EMOJIS: Record<Answer, string> = {
	met: "✅",
	later: "⏳",
	excused: "🙏",
	left: "👋",
};

// 여러 개를 누른 사람은 앞에 있는 것으로 센다
const PRIORITY: Answer[] = ["left", "met", "excused", "later"];

interface MessageReaction {
	emoji: { name: string };
	me: boolean;
	count_details: { normal: number; burst: number };
}

/**
 * Discord API를 부른다. 이모지를 잇달아 달면 요청 제한에 걸리므로, 429면 알려 준 만큼 기다렸다가 다시 부른다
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

function buildCheckInContent(memberIds: string[]): string {
	const mentions = memberIds.map((id) => `<@${id}>`).join(" ");
	return `${mentions}
커피챗은 하셨나요? 아래에서 하나만 눌러 주세요 ☕
${EMOJIS.met} 했어요
${EMOJIS.later} 이번 주에 할게요
${EMOJIS.excused} 사정이 있어서 이번엔 못 했어요 (다음에도 참여할게요)
${EMOJIS.left} 커피챗을 그만할래요`;
}

/**
 * 조별 쓰레드에 확인 메시지를 보내고 메시지 ID를 돌려준다
 */
export async function sendCheckIn(
	botToken: string,
	{ threadId, memberIds }: CheckInGroup,
): Promise<string> {
	const res = await callDiscord(botToken, `/channels/${threadId}/messages`, {
		method: "POST",
		body: { content: buildCheckInContent(memberIds) },
	});
	const message = (await res.json()) as { id: string };
	return message.id;
}

/**
 * 조원이 누르기만 하면 되도록 확인 메시지에 이모지를 미리 단다. 이미 단 이모지는 그대로 둔다
 */
export async function addReactions(
	botToken: string,
	threadId: string,
	messageId: string,
): Promise<void> {
	for (const emoji of Object.values(EMOJIS)) {
		await callDiscord(
			botToken,
			`/channels/${threadId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`,
			{ method: "PUT" },
		);
	}
}

/**
 * 확인 메시지의 반응을 읽어 조원별 참여 결과를 돌려준다.
 * 조원이 아닌 사람의 반응은 무시하고, 아무것도 누르지 않은 조원은 none으로 센다
 */
export async function readAttendance(
	botToken: string,
	{ threadId, messageId, memberIds }: CheckInGroup,
): Promise<Map<string, Attendance>> {
	const path = `/channels/${threadId}/messages/${messageId}`;
	const message = await callDiscord(botToken, path);
	const { reactions = [] } = (await message.json()) as {
		reactions?: MessageReaction[];
	};

	const findUsers = async (answer: Answer): Promise<Set<string>> => {
		const emoji = EMOJIS[answer];
		const reaction = reactions.find((r) => r.emoji.name === emoji);
		if (!reaction) return new Set();

		// 일반 반응(0)과 슈퍼 반응(1)은 따로 조회해야 한다. 봇이 미리 단 것뿐이면 조회하지 않는다
		const { normal, burst } = reaction.count_details;
		const types = [
			...(normal > Number(reaction.me) ? [0] : []),
			...(burst > 0 ? [1] : []),
		];
		const userIds = new Set<string>();
		for (const type of types) {
			const res = await callDiscord(
				botToken,
				`${path}/reactions/${encodeURIComponent(emoji)}?type=${type}&limit=100`,
			);
			for (const user of (await res.json()) as { id: string }[]) {
				userIds.add(user.id);
			}
		}
		return userIds;
	};

	const attendance = new Map<string, Attendance>(
		memberIds.map((id) => [id, "none"]),
	);
	for (const answer of PRIORITY.toReversed()) {
		const userIds = await findUsers(answer);
		for (const id of memberIds) {
			if (userIds.has(id)) attendance.set(id, answer);
		}
	}
	return attendance;
}
