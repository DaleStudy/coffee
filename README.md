# Coffee Chat ☕

디스코드 서버에서 커피챗 참여자를 자동으로 매칭해주는 봇입니다.

## 기능

- `/coffee join` / `/coffee leave` 슬래시 명령어로 참여/탈퇴
- Discord Role 기반 참여자 자동 조회
- 중복 방지 알고리즘으로 매칭 생성 (최근 4회 이력 확인)
- Discord Bot API로 매칭 결과 발표
- GitHub Actions를 통한 격주 자동 실행
- 매칭 이력 자동 PR 생성

## 설치 방법

### 1. Bun 설치

```bash
curl -fsSL https://bun.sh/install | bash
```

### 2. 의존성 설치

```bash
bun install
```

## 환경변수 설정

### 매칭 실행 (`bun run match`)

| 환경변수            | 설명                                                                  | 필수 |
| ------------------- | --------------------------------------------------------------------- | ---- |
| `DISCORD_BOT_TOKEN` | Discord Bot 토큰 (서버 멤버 조회 및 쓰레드 생성에 사용)               | Yes  |
| `DISCORD_SERVER_ID` | Discord 서버(Guild) ID                                                | Yes  |
| `FORCE_RUN`         | `true`로 설정 시 스케줄 무시하고 즉시 실행                            | No   |
| `DRY_RUN`           | `true`로 설정 시 매칭 결과만 콘솔에 출력 (이력 저장/쓰레드 생성 스킵) | No   |
| `MATCH_ROLE`        | 특정 역할만 매칭 (예: `coffee`)                                       | No   |

### 리마인드 실행 (`bun run remind`)

| 환경변수            | 설명                                                 | 필수 |
| ------------------- | ---------------------------------------------------- | ---- |
| `DISCORD_BOT_TOKEN` | Discord Bot 토큰 (쓰레드 메시지 조회 및 전송에 사용) | Yes  |
| `FORCE_RUN`         | `true`로 설정 시 매칭 후 3일이 안 지났어도 실행      | No   |
| `MATCH_ROLE`        | 특정 역할만 리마인드 (예: `coffee`)                  | No   |

### Worker (Cloudflare)

| 환경변수                 | 설명                               | 설정 위치         |
| ------------------------ | ---------------------------------- | ----------------- |
| `DISCORD_PUBLIC_KEY`     | Discord 요청 서명 검증용 공개키    | `wrangler.jsonc`  |
| `DISCORD_APPLICATION_ID` | Discord 앱 ID (슬래시 명령어 등록) | `wrangler.jsonc`  |
| `DISCORD_SERVER_ID`      | Discord 서버 ID                    | `wrangler.jsonc`  |
| `DISCORD_BOT_TOKEN`      | Discord Bot 토큰                   | `wrangler secret` |

> 매칭 결과를 발표할 채널 ID와 참여자 Role ID는 `data/roles.json`에서 관리합니다.

### GitHub Actions 설정

1. Repository Settings > Secrets and variables > Actions
2. **Secrets** 탭에서 추가:
   - `DISCORD_BOT_TOKEN`
   - `CLOUDFLARE_API_TOKEN` — Worker 자동 배포용 ([발급 방법](https://dash.cloudflare.com/profile/api-tokens)에서 "Edit Cloudflare Workers" 템플릿 사용)
3. **Variables** 탭에서 추가:
   - `DISCORD_SERVER_ID`

## Discord 봇 설정

### Bot 생성

1. [Discord Developer Portal](https://discord.com/developers/applications) 접속
2. "New Application" 클릭하여 앱 생성
3. Bot 메뉴에서 "Add Bot" 클릭
4. "Reset Token"으로 토큰 발급 → `DISCORD_BOT_TOKEN`으로 사용

### Bot 토큰 업데이트

Discord Developer Portal에서 토큰을 재발급하면 아래 **3곳 모두** 업데이트해야 합니다:

| 위치                         | 업데이트 방법                                             |
| ---------------------------- | --------------------------------------------------------- |
| **GitHub Actions Secret**    | `gh secret set DISCORD_BOT_TOKEN`                         |
| **Cloudflare Worker Secret** | `bunx wrangler secret put DISCORD_BOT_TOKEN`              |
| **로컬 개발 환경**           | `.dev.vars` 파일의 `DISCORD_BOT_TOKEN=` 값 수정           |

### Bot 권한 설정

1. Bot 메뉴 > Privileged Gateway Intents
2. **SERVER MEMBERS INTENT** 활성화 (필수)
3. OAuth2 > URL Generator에서 권한 설정:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `Read Messages/View Channels`, `Read Message History`, `Send Messages`, `Send Messages in Threads`, `Create Public Threads`, `Manage Roles`
4. 생성된 URL로 서버에 봇 초대
5. **중요**: 서버 설정 > 역할에서 봇 역할이 커피챗 Role보다 **위에** 위치해야 합니다

### Interactions Endpoint URL 설정

슬래시 명령어(`/coffee join`, `/coffee leave`)를 사용하려면 Worker 배포 후 Endpoint URL을 등록해야 합니다.

1. [Discord Developer Portal](https://discord.com/developers/applications) → 앱 선택
2. General Information → **Interactions Endpoint URL**에 `https://coffee.dalestudy.com/api/discord` 입력
3. "Save Changes" 클릭 (Discord가 자동으로 PING 검증을 수행)

### ID 확인 방법

1. Discord 설정 > 고급 > 개발자 모드 활성화
2. 서버 이름 우클릭 > "서버 ID 복사" → `DISCORD_SERVER_ID`
3. 서버 설정 > 역할 > 역할 우클릭 > "역할 ID 복사" → `DISCORD_ROLE_ID`

## 사용 방법

### 로컬 실행

```bash
# 매칭 실행
DISCORD_BOT_TOKEN="your-token" \
DISCORD_SERVER_ID="your-server-id" \
bun run match

# Dry-run (Discord에 영향 없이 매칭 결과만 확인)
DRY_RUN=true \
DISCORD_BOT_TOKEN="your-token" \
DISCORD_SERVER_ID="your-server-id" \
bun run match
```

### GitHub Actions 자동 실행

- **스케줄**: 매주 월요일 UTC 00:00 (KST 09:00)
- **격주 실행**: 짝수 주차에만 실행
- 수동 실행 시에는 주차 상관없이 실행
- **리마인드**: 매주 목요일 UTC 00:00 (KST 09:00)에 `remind.yml`이 실행. 매칭 후 3일이 지나도록 봇의 첫 안내 말고는 메시지가 없는 조별 쓰레드에 한 번 리마인드 전송

### 수동 실행

```bash
# GitHub CLI 사용
gh workflow run match.yml

# 또는 GitHub 웹에서
# Actions > Coffee Chat Matching > Run workflow
```

## 실행 흐름

1. Discord API로 Role 기반 참여자 조회
2. 매칭 이력 로드 (`data/history.json`)
3. 중복 방지 알고리즘으로 매칭 생성
4. Discord Bot API로 결과 발표
5. `history.json`에 새 매칭과 조별 쓰레드 ID 저장
6. 자동 PR 생성 (`chore/update-match-history-YYYY-MM-DD`)
7. 발표하지 못한 조가 있으면 실행을 실패로 종료 (이력은 그대로 반영되고, 워크플로 실패 알림이 감)

## 매칭 알고리즘

### 핵심 원칙

| 원칙                    | 설명                                       |
| ----------------------- | ------------------------------------------ |
| **2인 1조**             | 기본적으로 2명씩 매칭                      |
| **중복 방지**           | 최근 4회 이력 내 같은 조합 불가            |
| **적게 만난 사람 우선** | 과거에 적게 만난 사람일수록 매칭 확률 증가 |
| **경험 믹싱**           | 신규 멤버와 경험 많은 멤버가 섞이도록 유도 |

### 점수 기반 매칭

모든 가능한 페어에 대해 점수를 계산하고, 점수가 높을수록 매칭 확률이 높아집니다.

**종합 점수 = 만남 횟수 점수 (60%) + 경험 믹싱 점수 (40%)**

#### 만남 횟수 점수

```
점수 = 1 / (1 + 만남 횟수)
```

| 만남 횟수 | 점수 |
| --------- | ---- |
| 0회       | 1.0  |
| 1회       | 0.5  |
| 2회       | 0.33 |
| 3회       | 0.25 |

#### 경험 믹싱 점수

참여자의 경험 수준을 3단계로 분류합니다:

- **Newcomer**: 하위 25% (참여 횟수 적음)
- **Regular**: 중간 50%
- **Veteran**: 상위 25% (참여 횟수 많음)

| A \ B    | Newcomer | Regular | Veteran |
| -------- | -------- | ------- | ------- |
| Newcomer | **0.3**  | 0.8     | **1.0** |
| Regular  | 0.8      | 0.6     | 0.8     |
| Veteran  | **1.0**  | 0.8     | 0.5     |

→ 신규+신규 = 낮은 점수 (0.3), 신규+베테랑 = 높은 점수 (1.0)

### 매칭 과정

```mermaid
flowchart TD
    A[참여자 목록] --> B[경험 통계 계산]
    B --> C{홀수 인원?}
    C -->|Yes| D[1명 랜덤 선택 후 별도 보관]
    C -->|No| E[점수 매트릭스 생성]
    D --> E

    E --> F[최근 4회 중복 조합 필터링]
    F --> G[소프트맥스 확률 변환]
    G --> H[가중 무작위 선택]
    H --> I[선택된 페어 확정]
    I --> J{남은 인원 있음?}
    J -->|Yes| E
    J -->|No| K{홀수였음?}

    K -->|Yes| L[보관된 1명을<br/>최적 점수 조에 추가]
    K -->|No| M[매칭 완료]
    L --> M
```

### 예시

**점수 계산 예시**

```
참여자: A(베테랑), B(신규), C(레귤러), D(신규)

A-B 점수: 만남0회(1.0×0.6) + 베테랑-신규(1.0×0.4) = 1.0
A-C 점수: 만남1회(0.5×0.6) + 베테랑-레귤러(0.8×0.4) = 0.62
B-D 점수: 만남0회(1.0×0.6) + 신규-신규(0.3×0.4) = 0.72

→ A-B 매칭 확률이 가장 높음
```

**홀수 인원 (5명)**

```
참여자: A, B, C, D, E
         ↓ E를 랜덤 선택 후 보관
         ↓ 나머지 4명 점수 기반 매칭
  중간: [A-B] [C-D]
         ↓ E를 점수가 가장 높은 조에 추가
결과: [A-B-E] [C-D]
      (3인조 × 1, 2인조 × 1)
```

### 중복 방지

최근 **4회** 매칭 이력을 확인하여 같은 조합이 반복되지 않도록 합니다.

```json
// history.json 예시
{
  "matches": [
    {
      "date": "2024-01-01",
      "pairs": [
        ["A", "B"],
        ["C", "D"]
      ]
    },
    {
      "date": "2024-01-15",
      "pairs": [
        ["A", "C"],
        ["B", "D"]
      ]
    },
    {
      "date": "2024-01-29",
      "pairs": [
        ["A", "D"],
        ["B", "C"]
      ]
    },
    {
      "date": "2024-02-12",
      "pairs": [
        ["A", "B"],
        ["C", "D"]
      ]
    }
  ]
}
```

위 이력 기준:

- 불가능한 조합: `A-B`, `C-D`, `A-C`, `B-D`, `A-D`, `B-C`
- 4회 이전 이력은 다시 매칭 가능
- 불가능한 조합이 모두 최근 4회에 포함된 경우, fallback으로 가능한 조합 선택

## 제약사항 및 향후 계획

| 현재 제약사항                                          | 개선 방향                         |
| ------------------------------------------------------ | --------------------------------- |
| JSON 파일 기반 저장 (동시성 제어 없음, 스케일링 한계)  | PostgreSQL/MongoDB로 마이그레이션 |
| GitHub Actions 실행 (매칭 주기 변경 시 코드 수정 필요) | 설정 관리 시스템                  |

## 개발

```bash
# 테스트 실행
bun test

# 린트 검사
bun run lint

# 포맷팅
bun run format

# 타입 체크
bun run typecheck

# 사이트 로컬 개발
bun run dev

# 사이트 빌드
bun run build

# 배포 (빌드 + wrangler deploy)
bun run deploy

# 슬래시 명령어 등록
bun run register-commands
```

### 배포

웹사이트와 Discord 슬래시 명령어는 Astro + @astrojs/cloudflare로 통합 배포됩니다.

#### 자동 배포

`main` 브랜치에 push되면 GitHub Actions(`deploy.yml`)가 빌드 및 배포합니다. `DISCORD_BOT_TOKEN`은 GitHub secret에서 배포할 때 Worker secret으로 넣습니다.

> 배포 URL: `https://coffee.dalestudy.com`

#### 최초 설정

새로운 환경에 처음 배포할 때만 필요합니다.

```bash
# 1. 의존성 설치
bun install

# 2. Cloudflare 로그인
bunx wrangler login

# 3. 빌드 + 배포
bun run deploy

# 4. Bot 토큰 등록 (프롬프트에 토큰 입력)
bunx wrangler secret put DISCORD_BOT_TOKEN

# 5. 슬래시 명령어 등록
bun run register-commands
```

마지막으로 [Discord Developer Portal](https://discord.com/developers/applications) → 앱 선택 → General Information → **Interactions Endpoint URL**에 `https://coffee.dalestudy.com/api/discord`를 입력합니다.

#### 멤버 추가 (Cloudflare 계정)

새로운 팀 멤버가 Worker를 배포하거나 관리하려면 Cloudflare 계정에 멤버로 추가해야 합니다.

1. [Cloudflare 대시보드](https://dash.cloudflare.com) 로그인
2. Manage account → Members
3. **Invite** 클릭 → 이메일 주소 입력
4. 역할 선택:
   - **Administrator**: 모든 권한 (배포, secret 관리 등)
   - **Worker Admin**: Worker 관련 권한만

초대받은 멤버는 이메일의 초대 링크를 클릭하여 수락하면 됩니다.

#### 로컬 개발

```bash
# .dev.vars 파일에 DISCORD_BOT_TOKEN 설정
echo 'DISCORD_BOT_TOKEN=your-token' > .dev.vars

# 로컬 서버 시작
bun run dev
```

## 라이선스

MIT
