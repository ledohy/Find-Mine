# API 목록

모든 API는 `/api` 아래에 있고, 로그인 후 받은 토큰을 `Authorization: Bearer <token>`으로 보냅니다.
상태를 바꾸는 요청(POST·PATCH)은 `Content-Type: application/json`이어야 합니다.

오류 응답: `{ "error": { "code": "...", "message": "...", "fields": { "필드": "이유" } } }`

| 상태 | code | 의미 |
|---|---|---|
| 400 | `BAD_INPUT` | 입력값 오류(`fields`에 필드별 이유) |
| 401 | `UNAUTHORIZED` | 로그인 필요, 토큰 무효 |
| 403 | `FORBIDDEN` | 역할·소유권·소속 사무실 위반 |
| 404 | `NOT_FOUND` | 대상 없음(볼 수 없는 물품 포함) |
| 409 | `INVALID_STATE` / `DUPLICATE` | 허용되지 않은 상태 변경 / 중복 |
| 413 | `TOO_LARGE` | 요청 본문 20KB 초과 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | JSON이 아닌 요청 |
| 429 | `TOO_MANY_ATTEMPTS` | 로그인 실패 5회 초과(1분) |
| 500 | `INTERNAL_ERROR` | 저장 오류(트랜잭션 롤백, 변경 없음) |

## 인증·계정

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| POST | `/api/auth/signup` | 누구나 | `{ student_no, email(@jbnu.ac.kr), password, name }` → 항상 USER |
| POST | `/api/auth/login` | 누구나 | `{ id(학번 또는 이메일), password }` → `{ token, user }` |
| GET | `/api/auth/me` | 누구나 | 현재 사용자(없으면 null), 오늘 날짜, 분류 목록 |
| GET | `/api/config` | 누구나 | 화면 설정: `{ map: { provider: 'kakao', kakaoJsKey } }` 또는 `{ map: { provider: 'osm' } }` |
| POST | `/api/auth/password` | 로그인 | `{ current, next }` 비밀번호 변경 |
| GET | `/api/admin/users?q=` | ADMIN | 사용자 검색 |
| PATCH | `/api/admin/users/:id/role` | ADMIN | `{ role, office_id? }` STAFF는 사무실 필수 |
| GET | `/api/admin/stats` | ADMIN | 상태별 개수, 사무실별 현황, 최근 7일 반환 |

## 학부사무실

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/offices` | 로그인 | 운영 중 사무실 + `stored_count`, 분류별 `categories`(관리자는 `?all=1`) |
| GET | `/api/offices/:id` | 로그인 | 사무실 하나 |
| GET | `/api/departments?q=` | 로그인 | 학과 목록(단과대학·캠퍼스·담당 사무실). `q`는 학과명·단과대학 검색 |
| POST | `/api/offices` | ADMIN | `{ name, building, room, lat, lng, phone, hours }` |
| PATCH | `/api/offices/:id` | ADMIN | 수정 |
| POST | `/api/offices/:id/deactivate` · `/activate` | ADMIN | 운영 중지(처리 중 물품 있으면 409)·재개 |

## 습득물

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/items?category=&office_id=&q=&sort=old&limit=&offset=` | 로그인 | 보관 중 목록(비공개 특징 제외), 기본 60개·최대 200개 |
| GET | `/api/items/:id` | 로그인 | 상세 + 사무실 위치. 보관 중이 아니면 담당자·습득자만 |
| GET | `/api/items/:id/history` | 담당자·습득자 | 상태 이력 |
| POST | `/api/items/deposits` | USER | 맡기기 등록 → DEPOSIT_REQUESTED |
| GET | `/api/items/deposits/me` | USER | 내가 맡긴 물건 |
| POST | `/api/items/:id/cancel-deposit` | 습득자 | 접수 전 취소 |
| POST | `/api/items` | STAFF·ADMIN | 직접 등록 → STORED(담당자는 자기 사무실) |
| GET | `/api/office/items?status=&older_than=` | STAFF·ADMIN | 내 사무실 물품(관리자는 `office_id`) |
| POST | `/api/items/:id/receive` | 그 사무실 담당자 | 접수 `{ secret_note? }` → STORED |
| POST | `/api/items/:id/reject-deposit` | 그 사무실 담당자 | 접수 거절 `{ reason }` |
| PATCH | `/api/items/:id` | 그 사무실 담당자 | 수정(보관·접수 대기만, 사무실 이동은 관리자) |
| POST | `/api/items/:id/dispose` | 그 사무실 담당자 | 폐기 + 대기 신청 자동 거절 |
| DELETE | `/api/items/:id` | 그 사무실 담당자 | 신청 기록 없을 때만 |

## 소유 신청

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| POST | `/api/items/:id/claims` | USER | `{ proof_text(10자+), contact, lost_report_id? }` |
| GET | `/api/claims/me` | USER | 내 신청(승인 시 수령 장소 안내) |
| PATCH | `/api/claims/:id` | 본인 | REQUESTED일 때 특징·연락처 수정 |
| POST | `/api/claims/:id/cancel` | 본인 | REQUESTED일 때 취소 |
| GET | `/api/claims?status=&item_id=` | STAFF·ADMIN | 내 사무실 신청 + 비공개 특징 |
| GET | `/api/claims/:id` | 본인·그 사무실 담당자 | 상세 + 이력 |
| POST | `/api/claims/:id/approve` | 그 사무실 담당자 | 승인 → `{ claim, autoRejected }` |
| POST | `/api/claims/:id/reject` | 그 사무실 담당자 | `{ reason }` |
| POST | `/api/claims/:id/complete` | 그 사무실 담당자 | 수령 확인 |
| POST | `/api/claims/:id/revoke` | 그 사무실 담당자 | `{ reason }` 미수령 회수 |

## 분실 신고

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| POST | `/api/reports` | USER | `{ title, category, lost_at, lost_place, description? }` |
| GET | `/api/reports/me` | USER | 내 신고 + 추천 수 `match_count` |
| GET | `/api/reports/:id` | 본인·관리자 | 상세 + 이력 |
| PATCH | `/api/reports/:id` | 본인 | OPEN일 때 수정 |
| POST | `/api/reports/:id/close` | 본인 | 종료 |
| GET | `/api/reports/:id/matches` | 본인·관리자 | 비슷한 습득물(같은 분류, 분실일~30일, 단어 일치 순) |
