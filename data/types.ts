export type MatchSchedule = "weekly" | "biweekly" | "monthly" | "manual";

export interface RoleConfig {
	name: string; // slug (autocomplete value)
	displayName: string; // Discord에 표시할 이름
	roleId: string; // Discord 역할 ID
	channelId: string; // 매칭 결과 발표 채널 ID
	schedule: MatchSchedule; // 매칭 주기
	groupSize: number; // 그룹당 인원 수 (기본 2)
	hidden?: boolean; // true면 /coffee 명령어의 역할 목록에 나오지 않는다. 운영진 시험용 역할에 쓴다
}
