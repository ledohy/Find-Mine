const { invalidState } = require('../errors');

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const TABLE = { ITEM: 'items', CLAIM: 'claims', REPORT: 'lost_reports' };

// 상태 변경 + 이력 기록. 반드시 transaction() 안에서 호출한다.
function createHistoryService(db) {
  function add(type, entityId, { action, from = null, to, actorId, reason = null, causeId = null }) {
    return Number(
      db.prepare(
        `INSERT INTO history (entity_type, entity_id, action, from_status, to_status, actor_id, reason, cause_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(type, entityId, action, from, to, actorId, reason, causeId).lastInsertRowid
    );
  }

  /**
   * 조건부 상태 변경: UPDATE ... WHERE id = ? AND status = ?
   * 다른 요청이 먼저 상태를 바꿨다면 0건이 갱신되어 409(트랜잭션 전체 롤백)가 된다.
   * extra: 함께 바꿀 컬럼 { 컬럼명: 값 }
   */
  function change(type, row, to, actorId, action, { reason = null, causeId = null, extra = {} } = {}) {
    const sets = ['status = ?', `updated_at = ${NOW}`];
    const vals = [to];
    for (const [k, v] of Object.entries(extra)) {
      sets.push(`${k} = ?`);
      vals.push(v);
    }
    const info = db
      .prepare(`UPDATE ${TABLE[type]} SET ${sets.join(', ')} WHERE id = ? AND status = ?`)
      .run(...vals, row.id, row.status);
    if (info.changes !== 1) throw invalidState('다른 요청이 먼저 상태를 바꿨습니다. 새로고침 후 다시 시도하세요.');
    return add(type, row.id, { action, from: row.status, to, actorId, reason, causeId });
  }

  function list(type, entityId) {
    return db
      .prepare(
        `SELECT h.*, u.name AS actor_name FROM history h JOIN users u ON u.id = h.actor_id
         WHERE h.entity_type = ? AND h.entity_id = ? ORDER BY h.id`
      )
      .all(type, entityId);
  }

  return { add, change, list };
}

module.exports = { createHistoryService };
