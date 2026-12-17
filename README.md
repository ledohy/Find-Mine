# Find Mine — 전북대 분실물 찾기

전북대학교 구성원이 **학번 또는 학교 이메일(@jbnu.ac.kr)** 로 로그인해, 주운 물건을 학과와 상관없이 **가까운 학부사무실**에 맡기고,
잃어버린 사람은 **분류별 목록이나 지도**에서 찾아 소유 신청을 하는 웹서비스입니다.
웹서비스설계(2026-2학기) 텀 프로젝트 결과물이며, 학교 공식 서비스가 아닙니다.

## 주요 기능

| 사용자 | 할 수 있는 일 |
|---|---|
| 학생(USER) | 습득물 목록·지도 보기(분류 칩, 검색, 사무실 필터), 주운 물건 맡기기 등록, 소유 신청("내 물건이에요"), 분실 신고와 비슷한 습득물 추천 |
| 사무실 담당자(STAFF) | 자기 사무실로 들어온 맡기기 접수·거절, 습득물 직접 등록·수정·폐기, 소유 신청 승인·거절·수령 확인·회수 |
| 관리자(ADMIN) | 학부사무실 등록·수정·운영 중지(지도 클릭으로 좌표 지정), 담당자 지정, 현황 통계 |

## 전북대 학과·사무실 데이터

단과대학 16곳(전주 14, 익산 특성화캠퍼스 2)과 본부 소속 학과를 포함한 **학과 111개**를 `scripts/jbnu-colleges.js`에 정리했습니다.
출처는 전북대학교 영문 홈페이지 Undergraduate 목록과 2027학년도 수시 모집요강이며, 학과 개편이 있으면 이 파일만 고치면 됩니다.
시드는 단과대학마다 학부사무실 하나와 공용 보관 장소 2곳(중앙도서관, 학생회관)을 만듭니다.
학생은 맡기기 화면에서 **학과 이름으로 사무실을 찾을** 수 있고, 사무실 안내에서 사무실별 담당 학과를 봅니다.
사무실 좌표는 대략값이라 관리자가 지도에서 **'위치 고치기'** 로 실제 위치를 지정하고, 호실·전화번호도 실제 값으로 입력합니다(임의 번호는 넣지 않았습니다).

## 핵심 흐름과 업무 규칙

```
습득물(items)
  [습득자 맡기기] DEPOSIT_REQUESTED ──접수(그 사무실 담당자)──▶ STORED ──승인──▶ RESERVED ──수령 확인──▶ RETURNED
        │                 └──접수 거절(사유)──▶ DEPOSIT_REJECTED       ▲            │
        └──습득자 취소──▶ DEPOSIT_CANCELED                             └──회수───────┘
  [담당자 직접 등록] ─────────────────────────▶ STORED ──폐기──▶ DISPOSED

소유 신청(claims)
  REQUESTED ──승인──▶ APPROVED ──수령 확인──▶ COMPLETED
     ├──거절(사유)·자동 거절──▶ REJECTED
     └──본인 취소──▶ CANCELED ◀──회수(사유)── APPROVED

분실 신고(lost_reports)
  OPEN ──연결된 소유 신청 수령 완료──▶ RESOLVED,  OPEN ──본인 종료──▶ CLOSED
```

| 행동 | 실행 주체 | 허용 조건 | 한 트랜잭션에서 함께 바뀌는 것 |
|---|---|---|---|
| 맡기기 등록 | 학생 | 운영 중인 사무실, 습득일 ≤ 오늘 | 물품 + 이력 |
| 접수 / 접수 거절 | **그 사무실** 담당자·관리자 | DEPOSIT_REQUESTED, 거절은 사유 필수 | 물품 상태 + 이력 |
| 맡기기 취소 | 습득자 본인 | 접수 전 | 물품 상태 + 이력 |
| 소유 신청 | 학생(습득자 본인 제외) | 물품 STORED, 특징 10자 이상, 진행 중인 내 신청 없음 | 신청 + 이력 |
| 승인 | 그 사무실 담당자 | 신청 REQUESTED, 물품 STORED | 물품 → RESERVED, **같은 물품의 다른 대기 신청 → REJECTED**(원인 이력 연결) |
| 수령 확인 | 그 사무실 담당자 | APPROVED | 물품 → RETURNED, 연결된 분실 신고 → RESOLVED |
| 회수 | 그 사무실 담당자 | APPROVED, 사유 필수 | 신청 → CANCELED, 물품 → STORED |
| 폐기 | 그 사무실 담당자 | STORED | 대기 중 신청 전부 → REJECTED |
| 삭제 | 그 사무실 담당자 | 신청 기록 없음(오등록 정정용), 그 외는 폐기 안내 | — |
| 사무실 운영 중지 | 관리자 | 처리 중(접수 대기·보관·반환 예정) 물품 없음 | — |

- **비공개 특징**: 담당자만 보는 `secret_note`와 신청자가 적은 특징을 나란히 비교해 승인합니다. 학생·다른 사무실 담당자에게는 서버에서 필드를 제거합니다.
- **트랜잭션**: 모든 쓰기는 `transaction(db, fn)`(`src/db.js`) 안에서 실행됩니다. 검사보다 먼저 `BEGIN IMMEDIATE`로 쓰기 잠금을 잡아 동시 요청을 직렬화하고, 예외가 나면 ROLLBACK 합니다.
- **동시 처리**: 상태 변경은 `UPDATE ... WHERE id = ? AND status = ?` 조건부 갱신이라 같은 요청이 두 번 와도 한 번만 처리됩니다.
- **중복 신청**: 서비스 검사 + 부분 UNIQUE 인덱스 `UNIQUE(item_id, user_id) WHERE status IN ('REQUESTED','APPROVED')`. 위반(2067)은 409로 바꿉니다.
- **이력**: 물품·신청·신고의 모든 상태 변경을 `history`에 같은 트랜잭션으로 남기고, 함께 바뀐 변경은 `cause_id`로 원인을 가리킵니다.
- **검사 순서**: 인증(401) → 역할(403) → 대상 존재(404) → 소유권·사무실(403) → 입력(400) → 상태·중복(409) → 저장.

## 폴더 구조

```
src/
  app.js          라우트와 인증·권한 미들웨어, 오류 응답
  db.js           SQLite 연결, 마이그레이션, 트랜잭션 헬퍼
  schema.sql      테이블·인덱스(부분 UNIQUE 포함)
  rules.js        학번·이메일 형식, 분류, 상태 전이 규칙
  services/       auth·offices·items·claims·reports·history·stats 업무 로직
public/           화면(바닐라 JS SPA, Leaflet 지도)
scripts/          db:init(관리자), db:seed(시연 데이터)
test/             node:test + supertest 자동화 테스트
docs/             API·ERD·상태 전이·배포·시연 문서
```

## 기술 스택

- Node.js 24 권장(22.13 이상), Express 5
- SQLite — Node 내장 `node:sqlite` (네이티브 빌드 없음)
- 인증: bcryptjs 비밀번호 해시 + JWT(HS256) `Authorization: Bearer`, 매 요청 토큰의 `sub`로 DB에서 사용자를 다시 읽음
- 화면: 빌드 없는 HTML/CSS/바닐라 JS 단일 페이지(`public/`), 지도는 카카오맵(키가 있을 때) 또는 Leaflet + OpenStreetMap(`public/map.js` 어댑터)
- 테스트: Node 내장 `node:test` + supertest

## 설치와 실행

Node.js 24 이상이 필요합니다(`node -v`로 확인). 아래 순서대로 한 번씩 실행하세요.

```bash
# 1. 코드 받기
git clone https://github.com/ledohy/Find-Mine.git
cd Find-Mine

# 2. 패키지 설치 (처음 한 번, 빠뜨리면 "Cannot find module" 오류)
npm install

# 3. 환경변수 파일 만들기 → .env를 열어 JWT_SECRET, ADMIN_PASSWORD, SEED_PASSWORD 값을 바꾸기
cp .env.example .env

# 4. DB 만들기 + 시연 데이터 (관리자, 사무실 18곳·학과 111개, 시연 계정, 습득물 12개)
npm run db:seed

# 5. 서버 실행
npm start
```

5번 후 브라우저에서 **http://localhost:3000** 을 엽니다(`0.0.0.0` 주소로는 열리지 않습니다).
로그인 계정은 [docs/demo.md](docs/demo.md)에 있습니다.

## 환경변수 (`.env`)

| 이름 | 기본값 | 설명 |
|---|---|---|
| `PORT` / `HOST` | `3000` / `0.0.0.0` | 서버 주소 |
| `DB_PATH` | `./data/app.db` | SQLite 파일 |
| `JWT_SECRET` | — | JWT 서명 키(32자 이상, 필수) |
| `JWT_EXPIRES_IN` | `8h` | 토큰 유효 시간 |
| `LOG_REQUESTS` | `true` | API 요청 로그 출력 |
| `KAKAO_JS_KEY` | (비움) | 카카오맵 JavaScript 키. 비워 두면 OpenStreetMap 지도 사용([설정 방법](docs/kakao-map.md)) |
| `ADMIN_STUDENT_NO` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | — | `db:init`이 만드는 관리자 |
| `SEED_PASSWORD` | — | `db:seed`가 만드는 시연 담당자·학생 공통 비밀번호 |

`.env`와 `data/`는 저장소에 올라가지 않습니다(`.gitignore`).

## DB 초기화

- `npm run db:init`: 테이블 생성(`src/schema.sql`) + 관리자 계정 생성·갱신. 여러 번 실행해도 안전합니다.
- `npm run db:seed`: 위 작업 + 단과대학 학부사무실 16곳·공용 2곳(좌표는 대략값, 관리 화면에서 수정 가능), 학과 111개, 담당자 2명, 학생 2명, 보관 중 습득물 12개.
- 처음부터 다시: 서버를 멈추고 `rm -rf data` 후 `npm run db:seed`.
- 나중에 추가된 컬럼은 서버 시작 시 `src/db.js`의 마이그레이션이 붙입니다.

## 테스트

```bash
npm test
```

테스트마다 인메모리 DB와 고정된 "오늘"로 앱을 띄워 실제 API를 호출하고, 거절 케이스는 응답 코드와 함께 DB를 다시 조회해 바뀌지 않았는지 확인합니다.
"처리 도중 저장 실패"는 SQLite 트리거로 특정 이력 INSERT를 실패시켜 만듭니다.

| 파일 | 검증 내용 |
|---|---|
| `test/auth.test.js` | 학번·학교 이메일 가입, 해시 저장, 중복 409, 역할 위조 불가, 로그인 실패 메시지, 토큰 변조·만료, 로그인 시도 제한, 비밀번호 변경 |
| `test/offices.test.js` | 사무실 등록·수정 권한, 좌표 범위, 담당자 지정, 운영 중지 조건, 지도용 개수, 관리자 통계 |
| `test/deposits.test.js` | 맡기기 → 접수 → 공개, 다른 사무실 담당자 403, 접수 거절·취소, 동시 접수 |
| `test/items.test.js` | 비공개 특징 비노출, 분류·사무실·검색 필터, 수정·폐기·삭제 권한, 정렬, 보관 기한 필터 |
| `test/claims.test.js` | 소유 신청 흐름, 경쟁 신청 자동 거절과 원인 이력, 입력·권한·상태, 중복·동시 승인, 폐기 시 자동 거절 |
| `test/reports.test.js` | 분실 신고 권한, 비슷한 습득물 추천, 소유 신청 연결과 자동 해결 |
| `test/transactions.test.js` | 승인·수령·회수·맡기기 도중 실패 시 전체 롤백 |
| `test/app.test.js` | 헬스 체크, 보안 헤더, 413·415·400·404, 정적 파일 |
| `test/colleges.test.js` | 학과 데이터 중복·캠퍼스·좌표 범위 |
| `test/scenario.test.js` | 분실 신고 → 맡기기 → 접수 → 추천 → 신청 → 승인 → 수령 전체 흐름과 이력 순서 |

## 한계와 알려진 제약

- **오아시스(학교 통합 로그인) 연동은 하지 않았습니다.** 학교 인증 API를 쓸 수 없어, 학번(9자리)과 `@jbnu.ac.kr` 이메일 형식 검사로 대신합니다. 이메일 실제 소유 확인(메일 인증)은 없습니다.
- 학부사무실 좌표·호실·전화번호는 확인된 실제 값이 아닙니다. 좌표는 대략값이고 호실·전화는 비워 두었으며, 관리자 화면에서 입력합니다.
- 지도는 외부 인터넷이 필요합니다. 카카오맵은 Kakao Developers에 등록한 도메인에서만 열리고, 실패하면 OpenStreetMap으로 자동 대체됩니다.
- 사진 업로드는 없습니다(비공개 특징 글로 본인 확인).
- JWT 방식이라 로그아웃은 화면에서 토큰을 지우는 것이고, 서버에서 토큰을 즉시 무효화하지는 않습니다. 대신 요청마다 DB에서 사용자를 다시 읽어 역할 변경은 바로 반영됩니다.

## 개발 과정과 AI 활용

기능·수정 단위로 커밋했습니다(`git log --oneline`에서 `feat|fix|test|docs: …` 형식으로 확인 가능).
설계·구현 과정에서 AI 도구(Claude)를 사용했으며, 사용 범위와 직접 검증한 내용은 보고서(docs/report.pdf) 5장에 정리합니다.
