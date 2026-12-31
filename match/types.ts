export interface MatchRecord {
	date: string;
	pairs: string[][];
	/** pairs와 같은 순서의 조별 쓰레드 ID. 매칭 결과를 발표하지 못한 조와, 쓰레드 ID를 남기기 전 회차의 조는 null */
	threads?: (string | null)[];
}

export interface MatchHistory {
	matches: MatchRecord[];
}

/** 확인 메시지를 보낼 회차 */
export interface CheckInRound {
	id: string;
	date: string;
	/** 아직 확인 메시지를 보내지 않은 조 */
	groups: { position: number; threadId: string; memberIds: string[] }[];
}

export interface Participant {
	id: string;
	username: string;
}

export type ExperienceLevel = "newcomer" | "regular" | "veteran";

export interface ExperienceStats {
	matchCounts: Map<string, number>;
	maxCount: number;
}

export interface MatchingOptions {
	groupSize?: number; // 기본 2
}

export type { MatchSchedule, RoleConfig } from "../data/types.ts";
