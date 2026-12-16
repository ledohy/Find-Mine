// 업무 규칙 상수

// 전북대 학번: 9자리 숫자(입학연도 4자리 + 5자리)
const STUDENT_NO_RE = /^(19|20)\d{7}$/;
// 학교 이메일만 허용
const JBNU_EMAIL_RE = /^[a-z0-9._%+-]+@jbnu\.ac\.kr$/;

module.exports = { STUDENT_NO_RE, JBNU_EMAIL_RE };
