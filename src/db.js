const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}

/**
 * 쓰기 트랜잭션 헬퍼.
 * 검사용 SELECT보다 먼저 BEGIN IMMEDIATE로 쓰기 잠금을 잡아 동시에 들어온 요청을 직렬화한다.
 * fn이 정상 반환하면 COMMIT, 예외가 나면 ROLLBACK 후 다시 던진다.
 */
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw err;
  }
}

const SQLITE_CONSTRAINT_UNIQUE = 2067;
const isUniqueViolation = (e) => Boolean(e) && e.errcode === SQLITE_CONSTRAINT_UNIQUE;

module.exports = { openDb, transaction, isUniqueViolation };
