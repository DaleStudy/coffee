import {
	foreignKey,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
} from "drizzle-orm/sqlite-core";

// 참여 결과: 했어요, 이번 주에 할게요, 사정이 있어 못 했어요, 그만할래요, 응답 없음
export const ATTENDANCES = ["met", "later", "excused", "left", "none"] as const;
export type Attendance = (typeof ATTENDANCES)[number];

// 매칭 한 회차
export const rounds = sqliteTable(
	"rounds",
	{
		id: text("id").primaryKey(), // `<역할>:<matched_at>`
		role: text("role").notNull(), // data/roles.json 의 name
		matchedAt: text("matched_at").notNull(), // 매칭한 시각 (UTC, ISO 8601). 회차 순서를 정한다
	},
	(t) => [index("rounds_role_matched_at_idx").on(t.role, t.matchedAt)],
);

// 회차 안의 조
export const groups = sqliteTable(
	"groups",
	{
		roundId: text("round_id")
			.notNull()
			.references(() => rounds.id, { onDelete: "cascade" }),
		position: integer("position").notNull(), // 회차 안에서의 순서 (0부터)
		threadId: text("thread_id"), // 조별 쓰레드 ID. 매칭 결과를 발표하지 못한 조는 null
		checkInMessageId: text("check_in_message_id"), // 확인 메시지 ID. 보내지 않았으면 null
	},
	(t) => [primaryKey({ columns: [t.roundId, t.position] })],
);

// 조에 속한 사람
export const groupMembers = sqliteTable(
	"group_members",
	{
		roundId: text("round_id").notNull(),
		groupPosition: integer("group_position").notNull(),
		userId: text("user_id").notNull(), // Discord 사용자 ID
		attendance: text("attendance", { enum: ATTENDANCES }), // 참여 결과. 투표 결과를 읽기 전이면 null
	},
	(t) => [
		primaryKey({ columns: [t.roundId, t.groupPosition, t.userId] }),
		foreignKey({
			columns: [t.roundId, t.groupPosition],
			foreignColumns: [groups.roundId, groups.position],
		}).onDelete("cascade"),
	],
);
