const { badInput } = require('./errors');

// 필드별 검사 결과를 모아 한 번에 400으로 돌려준다. rules: [필드명, 통과 여부, 메시지]
function check(rules) {
  const fields = {};
  for (const [name, ok, msg] of rules) if (!ok && !fields[name]) fields[name] = msg;
  if (Object.keys(fields).length) throw badInput('입력값을 확인하세요.', fields);
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const len = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;
const optLen = (v, max) => v == null || v === '' || (typeof v === 'string' && v.trim().length <= max);

module.exports = { check, str, len, optLen };
