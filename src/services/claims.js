const { transaction, isUniqueViolation } = require('../db');
const { forbidden, notFound, invalidState, duplicate } = require('../errors');
const { check, str, len } = require('../validate');
const { CLAIM_TRANSITIONS, MIN_PROOF_LENGTH } = require('../rules');

/**
 * 소유 신청 업무 규칙.
 *   REQUESTED --승인(담당자)--> APPROVED --수령 확인(담당자)--> COMPLETED
 *   REQUESTED --거절(담당자, 사유 필수)--> REJECTED
 *   REQUESTED --취소(본인)--> CANCELED,  APPROVED --회수(담당자)--> CANCELED
 * 검사 순서: 인증(401) → 역할(403) → 대상 존재(404) → 소유권·사무실(403) → 입력(400) → 상태·중복(409) → 저장
 */
function createClaimService(db, { history }) {
  const claimRow = (id) => db.prepare('SELECT * FROM claims WHERE id = ?').get(id);
  const itemRow = (id) => db.prepare('SELECT * FROM items WHERE id = ?').get(id);

  function load(id) {
    const c = claimRow(id);
    if (!c) throw notFound('신청');
    return c;
  }

  function detail(id) {
    return db
      .prepare(
        `SELECT c.*, i.title AS item_title, i.status AS item_status, i.category AS item_category, i.office_id,
                o.name AS office_name, u.name AS user_name, u.student_no AS user_student_no
         FROM claims c JOIN items i ON i.id = c.item_id JOIN offices o ON o.id = i.office_id
         JOIN users u ON u.id = c.user_id WHERE c.id = ?`
      )
      .get(id);
  }

  function validateBody(b) {
    check([
      ['proof_text', len(b.proof_text, MIN_PROOF_LENGTH, 500), `본인만 아는 특징을 ${MIN_PROOF_LENGTH}~500자로 적어 주세요.`],
      ['contact', len(b.contact, 1, 100), '연락처를 입력하세요.'],
    ]);
  }

  // ---- 신청 (학생) ----
  function create(user, itemId, body = {}) {
    return transaction(db, () => {
      const item = itemRow(itemId);
      if (!item || item.status !== 'STORED') throw notFound('보관 중인 물품');
      if (item.finder_id === user.id) throw forbidden('본인이 맡긴 물품에는 신청할 수 없습니다.');
      validateBody(body);
      // 선택: 내 분실 신고와 연결(찾으면 신고가 자동으로 해결 처리됨)
      let reportId = null;
      if (body.lost_report_id != null && body.lost_report_id !== '') {
        const rep = db.prepare('SELECT * FROM lost_reports WHERE id = ?').get(Number(body.lost_report_id));
        check([['lost_report_id', Boolean(rep) && rep.user_id === user.id && rep.status === 'OPEN', '연결할 수 있는 내 분실 신고가 아닙니다.']]);
        reportId = rep.id;
      }
      const mine = db
        .prepare(`SELECT 1 FROM claims WHERE item_id = ? AND user_id = ? AND status IN ('REQUESTED','APPROVED')`)
        .get(itemId, user.id);
      if (mine) throw duplicate('이 물품에 진행 중인 신청이 이미 있습니다.');
      let info;
      try {
        info = db
          .prepare('INSERT INTO claims (item_id, user_id, proof_text, contact, lost_report_id) VALUES (?, ?, ?, ?, ?)')
          .run(itemId, user.id, str(body.proof_text), str(body.contact), reportId);
      } catch (e) {
        if (isUniqueViolation(e)) throw duplicate('이 물품에 진행 중인 신청이 이미 있습니다.');
        throw e;
      }
      const id = Number(info.lastInsertRowid);
      history.add('CLAIM', id, { action: 'APPLY', to: 'REQUESTED', actorId: user.id });
      return detail(id);
    });
  }

  // ---- 내 신청 (학생) ----
  function listMine(user) {
    return db
      .prepare(
        `SELECT c.*, i.title AS item_title, i.status AS item_status, o.name AS office_name, o.building AS office_building,
                o.room AS office_room, o.hours AS office_hours, o.phone AS office_phone
         FROM claims c JOIN items i ON i.id = c.item_id JOIN offices o ON o.id = i.office_id
         WHERE c.user_id = ? ORDER BY c.id DESC`
      )
      .all(user.id);
  }

  function requireState(claim, action) {
    if (!CLAIM_TRANSITIONS[action].from.includes(claim.status)) {
      throw invalidState(`현재 상태(${claim.status})에서는 이 작업을 할 수 없습니다.`);
    }
  }

  // ---- 취소 (본인, REQUESTED) ----
  function cancel(user, id) {
    return transaction(db, () => {
      const c = load(id);
      if (c.user_id !== user.id) throw forbidden('본인의 신청만 취소할 수 있습니다.');
      requireState(c, 'CANCEL');
      history.change('CLAIM', c, 'CANCELED', user.id, 'CANCEL');
      return detail(id);
    });
  }

  // ---- 수정 (본인, REQUESTED) ----
  function update(user, id, body = {}) {
    return transaction(db, () => {
      const c = load(id);
      if (c.user_id !== user.id) throw forbidden('본인의 신청만 수정할 수 있습니다.');
      const next = { proof_text: body.proof_text ?? c.proof_text, contact: body.contact ?? c.contact };
      validateBody(next);
      if (c.status !== 'REQUESTED') throw invalidState('확인 대기 중인 신청만 수정할 수 있습니다.');
      db.prepare(
        `UPDATE claims SET proof_text = ?, contact = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'REQUESTED'`
      ).run(str(next.proof_text), str(next.contact), id);
      return detail(id);
    });
  }

  const canManage = (user, officeId) => user.role === 'ADMIN' || (user.role === 'STAFF' && user.office_id === officeId);
  function requireManager(user, claim) {
    const item = itemRow(claim.item_id);
    if (!canManage(user, item.office_id)) throw forbidden('물품을 보관 중인 사무실의 담당자만 처리할 수 있습니다.');
    return item;
  }

  // ---- 담당자: 내 사무실 물품에 들어온 신청(비교용 비공개 특징 포함) ----
  function listForStaff(user, { status, item_id } = {}) {
    const cond = [];
    const params = [];
    if (user.role === 'STAFF') { cond.push('i.office_id = ?'); params.push(user.office_id); }
    if (status) { cond.push('c.status = ?'); params.push(String(status)); }
    if (item_id) { cond.push('c.item_id = ?'); params.push(Number(item_id)); }
    const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
    return db
      .prepare(
        `SELECT c.*, i.title AS item_title, i.status AS item_status, i.secret_note AS item_secret_note,
                i.public_desc AS item_public_desc, o.name AS office_name, u.name AS user_name, u.student_no AS user_student_no
         FROM claims c JOIN items i ON i.id = c.item_id JOIN offices o ON o.id = i.office_id JOIN users u ON u.id = c.user_id
         ${where} ORDER BY c.id DESC`
      )
      .all(...params);
  }

  // ---- 상세 + 이력: 신청자 본인 또는 그 사무실 담당자 ----
  function get(user, id) {
    const c = load(id);
    const item = itemRow(c.item_id);
    const manager = canManage(user, item.office_id);
    if (!manager && c.user_id !== user.id) throw forbidden('본인의 신청만 볼 수 있습니다.');
    const d = detail(id);
    if (manager) d.item_secret_note = item.secret_note;
    return { claim: d, history: history.list('CLAIM', id) };
  }

  // 조건부로 물품 상태를 바꾸고 이력을 남긴다. 다른 요청이 먼저 바꿨다면 409로 트랜잭션 전체 롤백.
  function moveItem(item, to, actorId, action, opts) {
    return history.change('ITEM', item, to, actorId, action, opts);
  }

  // ---- 승인 (담당자): 신청 APPROVED + 물품 RESERVED + 같은 물품의 다른 대기 신청 REJECTED, 한 트랜잭션 ----
  function approve(user, id) {
    return transaction(db, () => {
      const c = load(id);
      const item = requireManager(user, c);
      requireState(c, 'APPROVE');
      if (item.status !== 'STORED') throw invalidState('보관 중인 물품의 신청만 승인할 수 있습니다.');
      const decided = { decided_by: user.id, decided_at: new Date().toISOString() };
      const causeId = history.change('CLAIM', c, 'APPROVED', user.id, 'APPROVE', { extra: decided });
      moveItem(item, 'RESERVED', user.id, 'RESERVE', { causeId });
      const others = db
        .prepare(`SELECT * FROM claims WHERE item_id = ? AND id != ? AND status = 'REQUESTED' ORDER BY id`)
        .all(c.item_id, c.id);
      const reason = `다른 신청(#${c.id})이 승인됨`;
      for (const o of others) {
        history.change('CLAIM', o, 'REJECTED', user.id, 'AUTO_REJECT', { reason, causeId, extra: { reject_reason: reason, ...decided } });
      }
      return { claim: detail(id), autoRejected: others.map((o) => o.id) };
    });
  }

  // ---- 거절 (담당자, 사유 필수) ----
  function reject(user, id, reason) {
    return transaction(db, () => {
      const c = load(id);
      requireManager(user, c);
      check([['reason', len(reason, 2, 200), '거절 사유를 2~200자로 입력하세요.']]);
      requireState(c, 'REJECT');
      history.change('CLAIM', c, 'REJECTED', user.id, 'REJECT', {
        reason: str(reason),
        extra: { reject_reason: str(reason), decided_by: user.id, decided_at: new Date().toISOString() },
      });
      return detail(id);
    });
  }

  // ---- 수령 확인 (담당자): 신청 COMPLETED + 물품 RETURNED ----
  function complete(user, id) {
    return transaction(db, () => {
      const c = load(id);
      const item = requireManager(user, c);
      requireState(c, 'COMPLETE');
      const causeId = history.change('CLAIM', c, 'COMPLETED', user.id, 'COMPLETE');
      moveItem(item, 'RETURNED', user.id, 'RETURN', { causeId });
      // 연결된 분실 신고가 진행 중이면 해결 처리
      if (c.lost_report_id) {
        const rep = db.prepare('SELECT * FROM lost_reports WHERE id = ?').get(c.lost_report_id);
        if (rep && rep.status === 'OPEN') history.change('REPORT', rep, 'RESOLVED', user.id, 'RESOLVE', { causeId });
      }
      return detail(id);
    });
  }

  // ---- 회수 (담당자): 승인 후 찾아가지 않음 → 신청 CANCELED + 물품 다시 STORED ----
  function revoke(user, id, reason) {
    return transaction(db, () => {
      const c = load(id);
      const item = requireManager(user, c);
      check([['reason', len(reason, 2, 200), '회수 사유를 2~200자로 입력하세요.']]);
      requireState(c, 'REVOKE');
      const causeId = history.change('CLAIM', c, 'CANCELED', user.id, 'REVOKE', { reason: str(reason) });
      moveItem(item, 'STORED', user.id, 'RESTORE', { causeId });
      return detail(id);
    });
  }

  return { load, detail, create, listMine, cancel, update, listForStaff, get, approve, reject, complete, revoke };
}

module.exports = { createClaimService };
