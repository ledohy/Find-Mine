# ERD

```mermaid
erDiagram
  offices ||--o{ users : "담당자 소속(STAFF)"
  offices ||--o{ items : "보관"
  offices |o--o{ departments : "담당 학과"
  users ||--o{ items : "습득자(finder_id)·등록자"
  users ||--o{ claims : "신청자"
  items ||--o{ claims : "소유 신청"
  users ||--o{ lost_reports : "분실 신고"
  lost_reports |o--o{ claims : "연결(선택)"
  users ||--o{ history : "처리자"

  departments {
    INTEGER id PK
    TEXT name
    TEXT college
    TEXT campus "전주|익산"
    INTEGER office_id FK "NULL=본부 소속"
  }
  offices {
    int id PK
    text name UK
    text building
    text room
    real lat
    real lng
    text phone
    text hours
    int is_active
  }
  users {
    int id PK
    text student_no UK
    text email UK
    text password_hash
    text name
    text role "USER|STAFF|ADMIN"
    int office_id FK
  }
  items {
    int id PK
    text title
    text category
    text found_place
    text found_at
    int office_id FK
    text public_desc
    text secret_note
    text status
    int finder_id FK
    int registered_by FK
  }
  claims {
    int id PK
    int item_id FK
    int user_id FK
    text proof_text
    text contact
    text status
    text reject_reason
    int decided_by FK
    int lost_report_id FK
  }
  lost_reports {
    int id PK
    int user_id FK
    text title
    text category
    text lost_at
    text lost_place
    text description
    text status "OPEN|RESOLVED|CLOSED"
  }
  history {
    int id PK
    text entity_type "ITEM|CLAIM|REPORT"
    int entity_id
    text action
    text from_status
    text to_status
    int actor_id FK
    text reason
    int cause_id FK
  }
```

## 제약과 인덱스

- `users.student_no`, `users.email` UNIQUE — 가입 중복 방지(위반 시 409).
- `claims` 부분 UNIQUE 인덱스 `(item_id, user_id) WHERE status IN ('REQUESTED','APPROVED')` — 진행 중 신청 중복 방지. 거절·취소 뒤에는 다시 신청할 수 있습니다.
- 상태 컬럼은 모두 `CHECK`로 허용 값만 저장합니다.
- `history.cause_id` — 승인 때문에 자동 거절된 신청처럼, 함께 바뀐 변경이 원인 이력을 가리킵니다.
