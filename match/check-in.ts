import {
	type APIButtonComponentWithCustomId,
	ButtonStyle,
	ComponentType,
	type RESTPostAPIChannelMessageJSONBody,
} from "discord-api-types/v10";
import { ATTENDANCES, type Attendance } from "../src/db/schema.ts";
import type { CheckInRound } from "./types.ts";
import { DISCORD_API_BASE } from "./webhook.ts";

const CUSTOM_ID_PREFIX = "attendance:";

const BUTTONS: Record<Attendance, { emoji: string; label: string }> = {
	met: { emoji: "✅", label: "했어요" },
	later: { emoji: "⏳", label: "이번 주에 할게요" },
	excused: { emoji: "🙏", label: "이번엔 못 했어요" },
	left: { emoji: "👋", label: "그만할래요" },
};

/**
 * 누른 버튼의 custom_id에서 참여 결과를 읽는다. 확인 메시지의 버튼이 아니면 undefined
 */
export function parseAttendance(customId: string): Attendance | undefined {
	return ATTENDANCES.find((a) => customId === `${CUSTOM_ID_PREFIX}${a}`);
}

function buildCheckInMessage(
	memberIds: string[],
): RESTPostAPIChannelMessageJSONBody {
	const mentions = memberIds.map((id) => `<@${id}>`).join(" ");
	return {
		content: `${mentions}\n커피챗은 하셨나요? 아래에서 하나만 눌러 주세요 ☕\n무엇을 눌렀는지 다른 조원에게는 보이지 않아요. 다시 누르면 응답이 바뀝니다.`,
		components: [
			{
				type: ComponentType.ActionRow,
				components: ATTENDANCES.map(
					(attendance): APIButtonComponentWithCustomId => ({
						type: ComponentType.Button,
						style: ButtonStyle.Secondary,
						custom_id: `${CUSTOM_ID_PREFIX}${attendance}`,
						label: BUTTONS[attendance].label,
						emoji: { name: BUTTONS[attendance].emoji },
					}),
				),
			},
		],
	};
}

/**
 * 조별 쓰레드에 참여 결과를 묻는 버튼 메시지를 보낸다
 */
export async function sendCheckIn(
	botToken: string,
	{ threadId, memberIds }: CheckInRound["groups"][number],
): Promise<void> {
	const res = await fetch(`${DISCORD_API_BASE}/channels/${threadId}/messages`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bot ${botToken}`,
		},
		body: JSON.stringify(buildCheckInMessage(memberIds)),
	});
	if (!res.ok) {
		throw new Error(`메시지 전송 실패: ${res.status} ${await res.text()}`);
	}
}
