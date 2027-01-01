import type { MatchSchedule } from "./types.ts";

const INTERVAL_DAYS: Record<Exclude<MatchSchedule, "manual">, number> = {
	weekly: 7,
	biweekly: 14,
	monthly: 28,
};

export const REMINDER_DELAY_DAYS = 3;
export const CHECK_IN_LEAD_DAYS = 7;

function daysBetween(from: Date, to: Date): number {
	return Math.floor((to.getTime() - from.getTime()) / 86400000);
}

/**
 * 마지막 매칭일 기준으로 오늘 매칭을 실행해야 하는지 판단
 */
export function shouldRunToday(
	schedule: MatchSchedule,
	today: Date = new Date(),
	lastMatchDate?: Date,
): boolean {
	if (schedule === "manual") return false;
	if (!lastMatchDate) return true;

	return daysBetween(lastMatchDate, today) >= INTERVAL_DAYS[schedule];
}

/**
 * 마지막 매칭 후 리마인드를 보낼 만큼 날이 지났는지 판단
 */
export function isReminderDue(
	lastMatchDate: Date,
	today: Date = new Date(),
): boolean {
	return daysBetween(lastMatchDate, today) >= REMINDER_DELAY_DAYS;
}

/**
 * 다음 매칭까지 1주 이하로 남아서 확인 메시지를 보낼 때인지 판단.
 * 매칭한 날과 다음 매칭을 할 날에는 보내지 않는다
 */
export function isCheckInDue(
	schedule: MatchSchedule,
	lastMatchDate: Date,
	today: Date = new Date(),
): boolean {
	if (schedule === "manual") return false;

	const elapsed = daysBetween(lastMatchDate, today);
	const remaining = INTERVAL_DAYS[schedule] - elapsed;
	return elapsed > 0 && remaining > 0 && remaining <= CHECK_IN_LEAD_DAYS;
}
