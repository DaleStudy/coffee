# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

디스코드 서버 멤버들을 자동으로 매칭하여 커피챗(1:1 대화)을 연결해주는 봇입니다. GitHub Actions가 매주 Worker를 불러 2주마다 매칭하며, 매칭 기록은 D1에 남기고, Discord Role 기반으로 참여자를 관리합니다. `/coffee join`과 `/coffee leave` 슬래시 명령어로 사용자가 직접 참여/탈퇴할 수 있으며, Astro + @astrojs/cloudflare 어댑터로 웹사이트와 서버리스 엔드포인트를 통합 배포합니다.

## Development Commands

```bash
# 로컬 D1에 마이그레이션 적용 (처음 한 번, 스키마가 바뀔 때마다)
bun run db:migrate:local

# 매칭 미리 보기 (bun run dev 를 띄운 뒤. 발표와 저장을 하지 않는다)
curl -X POST -H "Authorization: Bearer $DISCORD_BOT_TOKEN" "http://localhost:4321/api/match?dry_run=true"

# 스키마(src/db/schema.ts)를 바꾼 뒤 마이그레이션 파일 만들기
bun run db:generate

# 운영 D1에 마이그레이션 적용
bun run db:migrate:remote

# 테스트 실행
bun test

# 타입 체크
bun run typecheck

# Lint 체크
bun run lint

# 코드 포맷팅
bun run format

# 사이트 로컬 개발
bun run dev

# 사이트 빌드
bun run build

# 배포 (빌드 + wrangler deploy)
bun run deploy

# 슬래시 명령어 등록
bun run register-commands
```

## Architecture

### 프로젝트 구조

```
coffee/
├── src/                    ← Astro 소스 (웹사이트 + Discord 엔드포인트)
│   ├── pages/              ← 웹사이트 페이지 + API 엔드포인트
│   │   ├── api/discord.ts  ← Discord Interactions 핸들러
│   │   ├── api/match.ts    ← 매칭 실행 (match.yml 이 부른다)
│   │   ├── api/remind.ts   ← 리마인드 실행 (remind.yml 이 부른다)
│   │   ├── api/check-in.ts ← 확인 메시지 전송 (check-in.yml 이 부른다)
│   │   ├── index.astro     ← 메인 페이지
│   │   ├── features.astro
│   │   └── docs/
│   ├── components/
│   ├── layouts/
│   ├── content/
│   ├── styles/
│   ├── db/                 ← D1 스키마(schema.ts)와 연결(index.ts)
│   ├── lib/auth.ts         ← 매칭·리마인드·확인 메시지 엔드포인트의 봇 토큰 확인
│   └── lib/discord/        ← Discord 핸들러 로직
│       ├── handlers.ts     ← /coffee join, /coffee leave 처리
│       ├── verify.ts       ← Ed25519 서명 검증
│       ├── commands.ts     ← 명령어 정의
│       └── discord-api.ts  ← Discord REST API 호출
├── match/                  ← 매칭 로직 (Worker 안에서 실행)
│   ├── run.ts              ← 매칭, 리마인드, 확인 메시지의 전체 흐름 (runMatch, runRemind, runCheckIn)
│   ├── store.ts            ← D1에서 매칭 기록 읽고 쓰기
│   ├── members.ts          ← Discord REST API 멤버 조회
│   ├── roles.ts            ← 처리할 역할 선택
│   ├── matcher.ts          ← 매칭 알고리즘
│   ├── schedule.ts         ← 스케줄 체크
│   ├── webhook.ts          ← 매칭 결과 발표
│   ├── reminder.ts         ← 대화가 없는 조에 리마인드
│   ├── check-in.ts         ← 확인 메시지 전송과 반응 읽기
│   ├── testing.ts          ← 테스트용 메모리 DB
│   └── types.ts
├── drizzle/                ← D1 마이그레이션 (drizzle-kit 이 만든다)
├── data/                   ← 공유 데이터 + 타입
│   ├── roles.json          ← 역할 설정
│   ├── types.ts            ← 공유 타입 (RoleConfig 등)
│   └── */history.json      ← D1로 옮기기 전의 매칭 이력 (더 이상 읽지 않는다)
├── scripts/
│   ├── register-commands.ts
│   └── import-history.ts   ← 지난 매칭 이력을 D1에 넣는 SQL 생성
├── astro.config.mjs        ← Astro + @astrojs/cloudflare 설정
├── wrangler.jsonc           ← Cloudflare Worker 설정 (루트)
├── package.json             ← 단일 package.json
└── tsconfig.json            ← Astro tsconfig
```

### 매칭 실행 흐름 (match/run.ts 의 runMatch)

`match.yml`이 매주 월요일 Worker의 `POST /api/match`를 부른다. Worker가 아래를 실행한다.

1. **매칭 이력 로드** (`store.ts`) - D1에서 역할의 지난 회차 로드
2. **스케줄 체크** (`schedule.ts`) - 역할별 스케줄에 따라 매칭 실행 여부 판단 (`force=true`면 건너뜀)
3. **지난 참여 결과 저장** (`check-in.ts`) - 지난 확인 메시지의 반응을 읽어 조원별 `attendance`로 저장. 읽지 못한 조는 다음 매칭 때 다시 읽는다
4. **참여자 조회** (`members.ts`) - Discord REST API로 특정 Role을 가진 멤버 목록 가져오기
5. **매칭 생성** (`matcher.ts`) - Fisher-Yates 셔플 + 중복 방지 알고리즘
6. **Discord 발표** (`webhook.ts`) - Bot API로 매칭 결과 채널에 조별 쓰레드 생성
7. **회차 저장** (`store.ts`) - 새 회차를 조 구성, 조별 쓰레드 ID와 함께 D1에 저장
8. **발표 실패 알림** - 발표하지 못한 조가 있으면 회차를 저장한 뒤 500으로 답한다. `match.yml`이 실패로 끝나고, GitHub이 워크플로 실패를 알린다

### 리마인드 실행 흐름 (match/run.ts 의 runRemind)

`remind.yml`이 매주 목요일 Worker의 `POST /api/remind`를 부른다.

1. **매칭 이력 로드** (`store.ts`) - 역할별 마지막 회차와 조별 쓰레드 ID 로드
2. **날짜 체크** (`schedule.ts`) - 매칭 후 3일이 지났는지 판단 (`force=true`면 건너뜀)
3. **리마인드 전송** (`reminder.ts`) - 봇의 첫 안내 말고는 메시지가 없는 쓰레드에만 한 번 전송

### 확인 메시지 흐름 (match/run.ts 의 runCheckIn)

`check-in.yml`이 매주 월요일 Worker의 `POST /api/check-in`을 부른다.

1. **회차 로드** (`store.ts`) - 역할별 마지막 회차에서 쓰레드가 있는 조 로드
2. **날짜 체크** (`schedule.ts`) - 다음 매칭 1주 전인지 판단 (`force=true`면 건너뜀)
3. **전송** (`check-in.ts`) - 조별 쓰레드에 확인 메시지를 보내 메시지 ID를 저장하고, 이모지 ✅ ⏳ 🙏 👋 를 미리 단다. 여러 개를 누른 사람은 👋 > ✅ > 🙏 > ⏳ 순으로 하나만 센다
4. **전송 실패 알림** - 보내지 못한 조가 있으면 500으로 답한다. 다시 실행하면 빠진 메시지와 이모지만 채운다

세 엔드포인트는 `Authorization: Bearer <봇 토큰>` 헤더가 있어야 실행한다. 쿼리로 `role`(특정 역할만), `force=true`(날짜 조건 무시), `dry_run=true`(매칭 결과만 돌려주고 발표와 저장을 하지 않음, `/api/match`만)를 받는다.

### 슬래시 명령어 처리 흐름 (src/pages/api/discord.ts)

1. **서명 검증** (`verify.ts`) - Discord 요청의 Ed25519 서명 검증
2. **PING/PONG** - Discord 연결 확인 응답
3. **명령어 라우팅** (`handlers.ts`) - `/coffee join` 또는 `/coffee leave` 처리
4. **Role 관리** (`discord-api.ts`) - Discord REST API로 Role 추가/제거

### 핵심 알고리즘 (matcher.ts)

- **중복 방지**: 최근 4회 매칭 이력과 비교하여 같은 조합 회피 (최대 100번 재시도)
- **홀수 처리**: 참여자가 홀수일 경우 마지막 조를 3인 1조로 구성
- **데이터 구조**: D1에 회차(`rounds`), 조(`groups`), 조원(`group_members`) 테이블로 저장한다 (`src/db/schema.ts`). 조의 `thread_id`는 조별 쓰레드 ID이고, 발표하지 못한 조와 쓰레드 ID를 남기기 전 회차의 조는 `null`이다. `check_in_message_id`는 확인 메시지 ID이고, 조원의 `attendance`는 참여 결과(`met`, `later`, `excused`, `left`, `none`)다. 반응을 읽기 전이거나 확인 메시지를 보내지 않은 회차는 `null`이다. 코드에서는 `store.ts`가 조 구성을 회차별 `pairs`와 `threads`로 묶어 돌려준다

### 환경변수

**매칭, 리마인드, 확인 메시지 호출 (GitHub Actions)**:

- `DISCORD_BOT_TOKEN` - Discord Bot 토큰 (Secret). Worker의 `/api/match`, `/api/remind`, `/api/check-in`을 부를 때 쓴다

**Worker (Cloudflare)**:

- `DISCORD_PUBLIC_KEY` - 서명 검증용 공개키 (wrangler.jsonc var)
- `DISCORD_APPLICATION_ID` - Discord 앱 ID (wrangler.jsonc var)
- `DISCORD_SERVER_ID` - 서버 ID (wrangler.jsonc var)
- `DISCORD_BOT_TOKEN` - Bot 토큰 (GitHub secret, 배포 시 Worker secret으로 주입)
- `DB` - 매칭 기록을 담는 D1 데이터베이스 `coffee` (wrangler.jsonc 바인딩)

### 배포

- **웹사이트 + Worker**: GitHub Actions (`deploy.yml`, main push 시 배포). PR 미리보기는 `preview.yml`이 Workers Previews로 띄우고 PR이 닫히면 지운다 (설정은 `wrangler.jsonc`의 `previews`)
- **매칭 실행**: GitHub Actions (`match.yml`, 매주 월요일 cron)가 Worker의 `/api/match`를 부른다
- **리마인드 실행**: GitHub Actions (`remind.yml`, 매주 목요일 cron)가 Worker의 `/api/remind`를 부른다
- **확인 메시지 실행**: GitHub Actions (`check-in.yml`, 매주 월요일 cron)가 Worker의 `/api/check-in`을 부른다
- **D1 마이그레이션**: 배포가 자동으로 적용하지 않는다. 테이블이나 칸을 더하는 PR은 머지하기 전에, 지우는 PR은 머지하고 배포가 끝난 뒤에 `bun run db:migrate:remote`를 돌린다. Drizzle은 INSERT에 스키마의 모든 칸을 적으므로, 칸이 없는 DB에 새 코드가 먼저 나가면 회차를 저장하지 못한다
- **CI**: GitHub Actions (`ci.yml`, lint + test)

배포 URL: `https://coffee.dalestudy.com`
Discord Interactions Endpoint: `https://coffee.dalestudy.com/api/discord`

### 수동 배포

```bash
# Cloudflare 로그인 (계정 전환 시)
bunx wrangler login

# 빌드 + 배포
bun run deploy

# 슬래시 명령어 등록
bun run register-commands
```

### 새로운 Cloudflare 계정에 세팅하기

1. **Cloudflare 로그인**

   ```bash
   bunx wrangler login
   ```

2. **workers.dev 서브도메인 등록** (신규 계정인 경우)

   Cloudflare 대시보드 → Compute → Workers에서 서브도메인을 설정하거나, API로 등록:

   ```bash
   # 현재 서브도메인 확인
   curl -s "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/workers/subdomain" \
     -H "Authorization: Bearer <TOKEN>"

   # 서브도메인 변경 (기존 것 삭제 후 재등록)
   curl -s -X DELETE "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/workers/subdomain" \
     -H "Authorization: Bearer <TOKEN>"
   curl -s -X PUT "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/workers/subdomain" \
     -H "Authorization: Bearer <TOKEN>" \
     -H "Content-Type: application/json" \
     --data '{"subdomain": "원하는이름"}'
   ```

3. **D1 데이터베이스 만들기**

   ```bash
   bunx wrangler d1 create coffee   # 출력된 database_id 를 wrangler.jsonc 에 넣는다
   bun run db:migrate:remote
   ```

4. **배포**

   ```bash
   bun run deploy
   ```

4. **Bot 토큰 등록**

   ```bash
   bunx wrangler secret put DISCORD_BOT_TOKEN
   ```

5. **슬래시 명령어 등록**

   ```bash
   bun run register-commands
   ```

6. **Discord Interactions Endpoint URL 설정**

   [Discord Developer Portal](https://discord.com/developers/applications) → 앱 선택 → General Information → Interactions Endpoint URL에 `https://coffee.dalestudy.com/api/discord` 입력 후 저장

### 참고사항

- `wrangler.jsonc`의 `vars`에는 공개 가능한 값만 포함 (`DISCORD_PUBLIC_KEY`, `DISCORD_APPLICATION_ID`, `DISCORD_SERVER_ID`)
- `DISCORD_BOT_TOKEN`은 GitHub secret으로 관리하고 배포할 때 Worker secret으로 넣는다. `wrangler secret put`으로 따로 바꾸지 않는다
- Cloudflare 계정의 이메일 인증이 완료되어야 Worker 배포 가능

## Code Style

- **Runtime**: Bun (TypeScript 네이티브 지원)
- **Formatter**: Biome (tab indent, recommended rules)
- **Testing**: Bun test (`*.test.ts` 파일, `match/` 디렉토리)
- **Import**: ESM (`type: "module"`)

## Testing

테스트 파일은 `*.test.ts` 형식으로 작성하며, Bun의 test runner를 사용합니다.

```typescript
// expect().toBeDefined() 후 non-null assertion 사용 패턴
expect(capturedBody).toBeDefined();
const parsed = JSON.parse(capturedBody!); // OK in tests
```

이 패턴 때문에 `biome.json`에서 `noNonNullAssertion` 규칙이 비활성화되어 있습니다.
