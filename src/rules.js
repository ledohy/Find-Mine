// 업무 규칙 상수

// 전북대 학번: 9자리 숫자(입학연도 4자리 + 5자리)
const STUDENT_NO_RE = /^(19|20)\d{7}$/;
// 학번 앞 4자리(입학연도)가 올해보다 크면 잘못된 학번
const validEntranceYear = (no, today) => Number(no.slice(0, 4)) <= Number(today.slice(0, 4));
// 학교 이메일만 허용
const JBNU_EMAIL_RE = /^[a-z0-9._%+-]+@jbnu\.ac\.kr$/;

// 습득물 분류
const CATEGORIES = ['전자기기', '지갑·카드', '신분증·학생증', '가방', '의류', '책·노트', '열쇠', '우산', '기타'];

// 소유 신청 상태 전이표: 행동 → { from: 허용 상태, to: 결과 상태 }. 서비스와 테스트가 같은 표를 본다.
const CLAIM_TRANSITIONS = {
  CANCEL: { from: ['REQUESTED'], to: 'CANCELED' },
  APPROVE: { from: ['REQUESTED'], to: 'APPROVED' },
  REJECT: { from: ['REQUESTED'], to: 'REJECTED' },
  COMPLETE: { from: ['APPROVED'], to: 'COMPLETED' },
  REVOKE: { from: ['APPROVED'], to: 'CANCELED' },
};
const MIN_PROOF_LENGTH = 10;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// 한국 시간 기준 오늘 날짜(YYYY-MM-DD)
function todayKST() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

module.exports = { validEntranceYear, STUDENT_NO_RE, JBNU_EMAIL_RE, CATEGORIES, CLAIM_TRANSITIONS, MIN_PROOF_LENGTH, isValidDate, todayKST };
