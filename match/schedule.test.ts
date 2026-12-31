import { describe, expect, test } from "bun:test";
import { isCheckInDue, isReminderDue, shouldRunToday } from "./schedule.ts";

describe("shouldRunToday", () => {
	const today = new Date("2026-04-06T00:00:00Z");

	test("manual은 항상 false", () => {
		expect(shouldRunToday("manual", today)).toBe(false);
		expect(shouldRunToday("manual", today, new Date("2025-01-01"))).toBe(false);
	});

	test("이력이 없으면 즉시 실행", () => {
		expect(shouldRunToday("weekly", today)).toBe(true);
		expect(shouldRunToday("biweekly", today)).toBe(true);
		expect(shouldRunToday("monthly", today)).toBe(true);
	});

	test("weekly는 마지막 매칭 후 7일 이상 경과 시 실행", () => {
		// 7일 전 → 실행
		expect(shouldRunToday("weekly", today, new Date("2026-03-30"))).toBe(true);
		// 6일 전 → 대기
		expect(shouldRunToday("weekly", today, new Date("2026-03-31"))).toBe(false);
		// 14일 전 → 실행
		expect(shouldRunToday("weekly", today, new Date("2026-03-23"))).toBe(true);
	});

	test("biweekly는 마지막 매칭 후 14일 이상 경과 시 실행", () => {
		// 14일 전 → 실행
		expect(shouldRunToday("biweekly", today, new Date("2026-03-23"))).toBe(
			true,
		);
		// 13일 전 → 대기
		expect(shouldRunToday("biweekly", today, new Date("2026-03-24"))).toBe(
			false,
		);
		// 21일 전 → 실행
		expect(shouldRunToday("biweekly", today, new Date("2026-03-16"))).toBe(
			true,
		);
	});

	test("monthly는 마지막 매칭 후 28일 이상 경과 시 실행", () => {
		// 28일 전 → 실행
		expect(shouldRunToday("monthly", today, new Date("2026-03-09"))).toBe(true);
		// 27일 전 → 대기
		expect(shouldRunToday("monthly", today, new Date("2026-03-10"))).toBe(
			false,
		);
	});
});

describe("isReminderDue", () => {
	// 월요일 매칭 뒤의 목요일 실행
	const thursday = new Date("2026-04-09T00:05:00Z");

	test("매칭 후 3일 이상 지나면 리마인드한다", () => {
		// 월요일 매칭 (3일 전)
		expect(isReminderDue(new Date("2026-04-06"), thursday)).toBe(true);
		// 지난주 월요일 매칭 (10일 전)
		expect(isReminderDue(new Date("2026-03-30"), thursday)).toBe(true);
	});

	test("매칭 후 3일이 안 됐으면 기다린다", () => {
		// 화요일 수동 매칭 (2일 전)
		expect(isReminderDue(new Date("2026-04-07"), thursday)).toBe(false);
		// 같은 날 매칭
		expect(isReminderDue(new Date("2026-04-09"), thursday)).toBe(false);
	});
});

describe("isCheckInDue", () => {
	const monday = new Date("2026-04-27T03:00:00Z");
	const daysAgo = (days: number) =>
		new Date(Date.parse("2026-04-27") - days * 86400000);

	test("biweekly는 매칭 1주 뒤 월요일에만 보낸다", () => {
		expect(isCheckInDue("biweekly", daysAgo(0), monday)).toBe(false);
		expect(isCheckInDue("biweekly", daysAgo(7), monday)).toBe(true);
		expect(isCheckInDue("biweekly", daysAgo(14), monday)).toBe(false);
	});

	test("monthly는 매칭 3주 뒤 월요일에만 보낸다", () => {
		expect(isCheckInDue("monthly", daysAgo(14), monday)).toBe(false);
		expect(isCheckInDue("monthly", daysAgo(21), monday)).toBe(true);
		expect(isCheckInDue("monthly", daysAgo(28), monday)).toBe(false);
	});

	test("manual은 항상 false", () => {
		expect(isCheckInDue("manual", daysAgo(7), monday)).toBe(false);
	});
});
