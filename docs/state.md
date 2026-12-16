# 상태전이도

## 습득물

```mermaid
stateDiagram-v2
  [*] --> DEPOSIT_REQUESTED: 학생 맡기기 등록
  [*] --> STORED: 담당자 직접 등록
  DEPOSIT_REQUESTED --> STORED: 접수(그 사무실 담당자)
  DEPOSIT_REQUESTED --> DEPOSIT_REJECTED: 접수 거절(사유)
  DEPOSIT_REQUESTED --> DEPOSIT_CANCELED: 습득자 취소
  STORED --> RESERVED: 소유 신청 승인
  RESERVED --> RETURNED: 수령 확인
  RESERVED --> STORED: 회수(미수령)
  STORED --> DISPOSED: 폐기
```

## 소유 신청

```mermaid
stateDiagram-v2
  [*] --> REQUESTED: 학생 신청
  REQUESTED --> APPROVED: 승인
  REQUESTED --> REJECTED: 거절(사유) / 다른 신청 승인·물품 폐기로 자동 거절
  REQUESTED --> CANCELED: 본인 취소
  APPROVED --> COMPLETED: 수령 확인
  APPROVED --> CANCELED: 회수(사유)
```

## 분실 신고

```mermaid
stateDiagram-v2
  [*] --> OPEN: 등록
  OPEN --> RESOLVED: 연결된 소유 신청 수령 완료
  OPEN --> CLOSED: 본인 종료
```

그림에 없는 변경은 서버가 409 `INVALID_STATE`로 거절합니다. 소유 신청의 허용 전이는 `src/rules.js`의 `CLAIM_TRANSITIONS` 표에 모여 있습니다.
