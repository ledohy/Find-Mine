class AppError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    if (fields) this.fields = fields;
  }
}

// 400: fields에 필드별 이유를 담는다 → { error: { code, message, fields } }
const badInput = (message, fields) => new AppError(400, 'BAD_INPUT', message, fields);
const unauthorized = (msg = '로그인이 필요합니다.') => new AppError(401, 'UNAUTHORIZED', msg);
const forbidden = (msg = '권한이 없습니다.') => new AppError(403, 'FORBIDDEN', msg);
const notFound = (what = '대상') => new AppError(404, 'NOT_FOUND', `${what}을(를) 찾을 수 없습니다.`);
const invalidState = (msg) => new AppError(409, 'INVALID_STATE', msg);
const duplicate = (msg) => new AppError(409, 'DUPLICATE', msg);

module.exports = { AppError, badInput, unauthorized, forbidden, notFound, invalidState, duplicate };
