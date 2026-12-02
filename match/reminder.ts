import { REMINDER_DELAY_DAYS } from "./schedule.ts";
import type { MatchRecord } from "./types.ts";
import { DISCORD_API_BASE, SCHEDULER_URL } from "./webhook.ts";

interface ThreadMessage {
	author: { bot?: boolean };
}

function buildReminderContent(memberIds: string[]): string {
	const mentions = memberIds.map((id) => `<@${id}>`).join(" ");
	return `${mentions}\n매칭된 지 ${REMINDER_DELAY_DAYS}일이 지났어요. 아직 일정을 못 잡았다면 스케줄러로 가능한 시간을 맞춰 보세요 ☕\n${SCHEDULER_URL}\n이미 다른 곳에서 이야기하고 있다면 이 메시지는 넘겨 주세요!`;
}

/**
 * 봇의 첫 안내 말고는 아무 메시지도 없는 쓰레드인지 확인한다.
 * 리마인드를 보내면 메시지가 둘이 되므로 같은 쓰레드에 다시 보내지 않는다.
 */
async function isSilent(
	threadId: string,
	headers: Record<string, string>,
): Promise<boolean> {
	const res = await fetch(
		`${DISCORD_API_BASE}/channels/${threadId}/messages?limit=2`,
		{ headers },
	);
	if (!res.ok) {
		throw new Error(`메시지 조회 실패: ${res.status} ${await res.text()}`);
	}
	const messages = (await res.json()) as ThreadMessage[];
	// 봇에 메시지 기록 보기 권한이 없으면 Discord는 오류 대신 빈 목록을 준다
	if (messages.length === 0) {
		throw new Error(
			"메시지가 하나도 조회되지 않았습니다. 봇의 Read Message History 권한을 확인하세요.",
		);
	}
	return messages.length === 1 && messages[0].author.bot === true;
}

/**
 * 회차의 조별 쓰레드 가운데 대화가 없는 곳에 리마인드를 보내고, 보낸 수를 돌려준다
 */
export async function sendReminders(
	botToken: string,
	record: MatchRecord,
): Promise<number> {
	const headers = {
		"Content-Type": "application/json",
		Authorization: `Bot ${botToken}`,
	};

	let sent = 0;
	for (const [i, threadId] of (record.threads ?? []).entries()) {
		if (!threadId) continue;

		try {
			if (!(await isSilent(threadId, headers))) continue;

			const res = await fetch(
				`${DISCORD_API_BASE}/channels/${threadId}/messages`,
				{
					method: "POST",
					headers,
					body: JSON.stringify({
						content: buildReminderContent(record.pairs[i]),
					}),
				},
			);
			if (!res.ok) {
				throw new Error(`메시지 전송 실패: ${res.status} ${await res.text()}`);
			}
			sent++;
		} catch (error) {
			console.error(`쓰레드 ${threadId} 리마인드 중 오류 발생:`, error);
		}
	}

	return sent;
}
