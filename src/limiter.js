const { AppError } = require('./errors');

/**
 * 로그인 시도 제한: 같은 아이디로 window 안에 max번 실패하면 잠시 막는다(무차별 대입 방지).
 * 서버 메모리에 보관하므로 재시작하면 초기화된다.
 */
function createLoginLimiter({ max = 5, windowMs = 60_000, now = () => Date.now() } = {}) {
  const fails = new Map(); // key -> [시각...]

  const recent = (key) => (fails.get(key) || []).filter((t) => now() - t < windowMs);

  return {
    check(key) {
      if (recent(key).length >= max) {
        throw new AppError(429, 'TOO_MANY_ATTEMPTS', '로그인 실패가 많습니다. 1분 뒤에 다시 시도하세요.');
      }
    },
    fail(key) { fails.set(key, [...recent(key), now()]); },
    reset(key) { fails.delete(key); },
  };
}

module.exports = { createLoginLimiter };
