const { transaction } = require('../db');
const { notFound, forbidden, invalidState, duplicate } = require('../errors');
const { check, str, len, optLen } = require('../validate');
const { CATEGORIES, isValidDate } = require('../rules');

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

function createItemService(db, { today, history }) {
  const row = (id) => db.prepare('SELECT * FROM items WHERE id = ?').get(id);

  function load(id) {
    const it = row(id);
    if (!it) throw notFound('물품');
    return it;
  }

  function activeOffice(officeId) {
    return db.prepare('SELECT * FROM offices WHERE id = ? AND is_active = 1').get(Number(officeId));
  }

  function validate(b, { requireOffice = true } = {}) {
    check([
      ['title', len(b.title, 1, 50), '물품명을 1~50자로 입력하세요.'],
      ['category', CATEGORIES.includes(b.category), '분류를 선택하세요.'],
      ['found_place', len(b.found_place, 1, 100), '습득 장소를 입력하세요.'],
      ['found_at', isValidDate(b.found_at), '습득일을 YYYY-MM-DD로 입력하세요.'],
      ['found_at', !isValidDate(b.found_at) || b.found_at <= today(), '습득일은 미래일 수 없습니다.'],
      ['office_id', !requireOffice || Boolean(activeOffice(b.office_id)), '맡길 학부사무실을 선택하세요.'],
      ['public_desc', optLen(b.public_desc, 500), '공개 설명은 500자 이하입니다.'],
      ['secret_note', optLen(b.secret_note, 500), '비공개 특징은 500자 이하입니다.'],
    ]);
    return {
      title: str(b.title), category: b.category, found_place: str(b.found_place), found_at: b.found_at,
      office_id: Number(b.office_id), public_desc: str(b.public_desc), secret_note: str(b.secret_note),
    };
  }

  function insert(v, { status, finderId, registeredBy }) {
    const info = db
      .prepare(
        `INSERT INTO items (title, category, found_place, found_at, office_id, public_desc, secret_note, status, finder_id, registered_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(v.title, v.category, v.found_place, v.found_at, v.office_id, v.public_desc, v.secret_note, status, finderId, registeredBy);
    return Number(info.lastInsertRowid);
  }

  // 습득자(학생)가 가까운 학부사무실에 맡기기를 등록한다. 담당자가 접수하기 전까지 공개되지 않는다.
  function deposit(user, body = {}) {
    const v = validate(body);
    return transaction(db, () => {
      // 같은 물건을 두 번 등록하는 실수 방지: 같은 사무실·이름·습득일로 접수 대기 중인 내 맡기기가 있으면 거절
      const dup = db
        .prepare(`SELECT 1 FROM items WHERE finder_id = ? AND office_id = ? AND title = ? AND found_at = ? AND status = 'DEPOSIT_REQUESTED'`)
        .get(user.id, v.office_id, v.title, v.found_at);
      if (dup) throw duplicate('같은 물건의 맡기기가 이미 접수 대기 중입니다.');
      const id = insert(v, { status: 'DEPOSIT_REQUESTED', finderId: user.id, registeredBy: user.id });
      history.add('ITEM', id, { action: 'DEPOSIT', to: 'DEPOSIT_REQUESTED', actorId: user.id });
      return row(id);
    });
  }

  // 관리 권한: 관리자 또는 그 물품을 보관하는 사무실의 담당자
  function canManage(user, officeId) {
    return user.role === 'ADMIN' || (user.role === 'STAFF' && user.office_id === officeId);
  }
  function requireManager(user, item) {
    if (!canManage(user, item.office_id)) throw forbidden('이 물품을 보관하는 사무실의 담당자만 할 수 있습니다.');
  }

  // 담당자가 사무실에 직접 들어온 습득물을 등록한다(바로 STORED). 담당자는 자기 사무실에만 등록할 수 있다.
  function register(user, body = {}) {
    const officeId = user.role === 'STAFF' ? user.office_id : body.office_id;
    const v = validate({ ...body, office_id: officeId });
    return transaction(db, () => {
      const id = insert(v, { status: 'STORED', finderId: null, registeredBy: user.id });
      history.add('ITEM', id, { action: 'REGISTER', to: 'STORED', actorId: user.id });
      return row(id);
    });
  }

  // 담당자 접수: 습득자가 실제로 물건을 가져오면 DEPOSIT_REQUESTED → STORED (목록에 공개)
  function receive(user, id, body = {}) {
    return transaction(db, () => {
      const it = load(id);
      requireManager(user, it);
      check([['secret_note', optLen(body.secret_note, 500), '비공개 특징은 500자 이하입니다.']]);
      if (it.status !== 'DEPOSIT_REQUESTED') throw invalidState('접수 대기 중인 물품만 접수할 수 있습니다.');
      const extra = body.secret_note !== undefined ? { secret_note: str(body.secret_note) } : {};
      history.change('ITEM', it, 'STORED', user.id, 'RECEIVE', { extra });
      return row(id);
    });
  }

  // 담당자 접수 거절: 물건이 오지 않았거나 보관할 수 없는 경우, 사유 필수
  function rejectDeposit(user, id, reason) {
    return transaction(db, () => {
      const it = load(id);
      requireManager(user, it);
      check([['reason', len(reason, 2, 200), '거절 사유를 2~200자로 입력하세요.']]);
      if (it.status !== 'DEPOSIT_REQUESTED') throw invalidState('접수 대기 중인 물품만 거절할 수 있습니다.');
      history.change('ITEM', it, 'DEPOSIT_REJECTED', user.id, 'REJECT_DEPOSIT', { reason: str(reason) });
      return row(id);
    });
  }

  // 습득자 본인의 맡기기 취소(접수 전까지만)
  function cancelDeposit(user, id) {
    return transaction(db, () => {
      const it = load(id);
      if (it.finder_id !== user.id) throw forbidden('본인이 등록한 맡기기만 취소할 수 있습니다.');
      if (it.status !== 'DEPOSIT_REQUESTED') throw invalidState('이미 접수되었거나 처리된 맡기기는 취소할 수 없습니다.');
      history.change('ITEM', it, 'DEPOSIT_CANCELED', user.id, 'CANCEL_DEPOSIT');
      return row(id);
    });
  }

  // 내가 맡긴 물품 목록(습득자). 비공개 특징은 습득자에게도 보여 주지 않는다.
  function myDeposits(user) {
    return db
      .prepare(
        `SELECT i.id, i.title, i.category, i.found_place, i.found_at, i.status, i.created_at, o.name AS office_name,
                (SELECT h.reason FROM history h WHERE h.entity_type = 'ITEM' AND h.entity_id = i.id AND h.action = 'REJECT_DEPOSIT'
                 ORDER BY h.id DESC LIMIT 1) AS reject_reason
         FROM items i JOIN offices o ON o.id = i.office_id WHERE i.finder_id = ? ORDER BY i.id DESC`
      )
      .all(user.id);
  }

  // 사무실 담당자 화면: 내 사무실의 물품(상태별). 관리자는 사무실을 지정해 볼 수 있다.
  function officeQueue(user, { status, office_id, older_than } = {}) {
    const officeId = user.role === 'STAFF' ? user.office_id : Number(office_id) || null;
    const cond = [];
    const params = [];
    if (officeId) { cond.push('i.office_id = ?'); params.push(officeId); }
    if (status) { cond.push('i.status = ?'); params.push(status); }
    // 보관 기한 점검: 습득일이 N일 이상 지난 물품(폐기 후보)
    if (older_than) {
      const days = Math.max(0, Number(older_than) || 0);
      const limit = new Date(Date.parse(today() + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
      cond.push('i.found_at <= ?');
      params.push(limit);
    }
    const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
    return db
      .prepare(
        `SELECT i.*, o.name AS office_name, f.name AS finder_name, f.student_no AS finder_student_no,
                (SELECT COUNT(*) FROM claims c WHERE c.item_id = i.id AND c.status = 'REQUESTED') AS pending_claims
         FROM items i JOIN offices o ON o.id = i.office_id LEFT JOIN users f ON f.id = i.finder_id
         ${where} ORDER BY i.id DESC`
      )
      .all(...params);
  }

  // 학생·담당자에게 내려줄 때 비공개 특징을 서버에서 제거한다(관리 권한이 있을 때만 포함).
  function forViewer(item, user) {
    if (!item) return item;
    if (canManage(user, item.office_id)) return { ...item };
    const { secret_note, finder_id, registered_by, ...rest } = item; // eslint-disable-line no-unused-vars
    return rest;
  }

  // 공개 목록: 보관 중(STORED)인 물품만. 분류·사무실·검색어로 거른다.
  // 한 번에 돌려주는 개수: 기본 60, 최대 200
  const pageSize = (n) => Math.min(200, Math.max(1, Number.parseInt(n, 10) || 60));

  function list(user, { category, office_id, q, sort, limit, offset } = {}) {
    const cond = [`i.status = 'STORED'`];
    const params = [];
    if (category) { cond.push('i.category = ?'); params.push(String(category)); }
    if (office_id) { cond.push('i.office_id = ?'); params.push(Number(office_id)); }
    if (q) {
      const like = `%${String(q).trim().replace(/[%_]/g, '')}%`;
      cond.push('(i.title LIKE ? OR i.public_desc LIKE ? OR i.found_place LIKE ?)');
      params.push(like, like, like);
    }
    return db
      .prepare(
        `SELECT i.*, o.name AS office_name, o.building AS office_building
         FROM items i JOIN offices o ON o.id = i.office_id
         WHERE ${cond.join(' AND ')} ORDER BY ${sort === 'old' ? 'i.found_at ASC, i.id ASC' : 'i.found_at DESC, i.id DESC'}
         LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize(limit), Math.max(0, Number.parseInt(offset, 10) || 0))
      .map((it) => forViewer(it, user));
  }

  // 상세: 보관 중이면 누구나, 그 외 상태는 관리 담당자와 습득자 본인만 볼 수 있다(그 외에는 존재를 숨기고 404).
  function get(user, id) {
    const it = db
      .prepare(
        `SELECT i.*, o.name AS office_name, o.building AS office_building, o.room AS office_room,
                o.phone AS office_phone, o.hours AS office_hours, o.lat, o.lng
         FROM items i JOIN offices o ON o.id = i.office_id WHERE i.id = ?`
      )
      .get(id);
    if (!it) throw notFound('물품');
    const myClaim = db
      .prepare(`SELECT id, status FROM claims WHERE item_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1`)
      .get(id, user.id);
    const visible = it.status === 'STORED' || canManage(user, it.office_id) || it.finder_id === user.id || Boolean(myClaim);
    if (!visible) throw notFound('물품');
    // 내가 이 물품에 신청한 적이 있으면 함께 알려 준다(상세 화면에서 중복 신청 대신 내 신청으로 안내).
    return { ...forViewer(it, user), my_claim: myClaim ? { ...myClaim } : null, is_finder: it.finder_id === user.id };
  }

  // 담당자 수정: 보관 중이거나 접수 대기 중일 때만. 사무실 이동은 관리자만.
  function update(user, id, body = {}) {
    return transaction(db, () => {
      const it = load(id);
      requireManager(user, it);
      const officeId = user.role === 'ADMIN' && body.office_id !== undefined ? body.office_id : it.office_id;
      const v = validate({ ...it, ...body, office_id: officeId });
      if (!['STORED', 'DEPOSIT_REQUESTED'].includes(it.status)) throw invalidState('보관 중이거나 접수 대기 중인 물품만 수정할 수 있습니다.');
      db.prepare(
        `UPDATE items SET title=?, category=?, found_place=?, found_at=?, office_id=?, public_desc=?, secret_note=?, updated_at=${NOW}
         WHERE id=?`
      ).run(v.title, v.category, v.found_place, v.found_at, v.office_id, v.public_desc, v.secret_note, id);
      return row(id);
    });
  }

  // 폐기: 보관 기한이 지난 물품을 DISPOSED로. 사유가 없으면 기본 사유를 남긴다.
  function dispose(user, id, reason) {
    return transaction(db, () => {
      const it = load(id);
      requireManager(user, it);
      if (it.status !== 'STORED') throw invalidState('보관 중인 물품만 폐기할 수 있습니다.');
      const why = str(reason) || '보관 기한 경과';
      const causeId = history.change('ITEM', it, 'DISPOSED', user.id, 'DISPOSE', { reason: why });
      // 대기 중인 소유 신청은 함께 거절한다(한 트랜잭션).
      const pending = db.prepare(`SELECT * FROM claims WHERE item_id = ? AND status = 'REQUESTED'`).all(id);
      const msg = `물품 폐기: ${why}`;
      for (const c of pending) {
        history.change('CLAIM', c, 'REJECTED', user.id, 'AUTO_REJECT', { reason: msg, causeId, extra: { reject_reason: msg } });
      }
      return { ...row(id), rejected_claims: pending.length };
    });
  }

  function itemHistory(user, id) {
    const it = load(id);
    if (!canManage(user, it.office_id) && it.finder_id !== user.id) throw forbidden('담당자와 습득자만 이력을 볼 수 있습니다.');
    return history.list('ITEM', id);
  }

  // 삭제: 오등록 정정용. 신청 기록이 없고 아직 보관 단계(접수 대기·보관 중)일 때만. 그 외에는 폐기를 안내한다.
  function remove(user, id) {
    transaction(db, () => {
      const it = load(id);
      requireManager(user, it);
      const used = db.prepare('SELECT COUNT(*) AS n FROM claims WHERE item_id = ?').get(id).n;
      if (used > 0 || !['STORED', 'DEPOSIT_REQUESTED'].includes(it.status)) {
        throw invalidState('신청 기록이 있거나 처리된 물품은 삭제할 수 없습니다. 폐기 처리를 사용하세요.');
      }
      db.prepare(`DELETE FROM history WHERE entity_type = 'ITEM' AND entity_id = ?`).run(id);
      db.prepare('DELETE FROM items WHERE id = ?').run(id);
    });
  }

  return { load, deposit, canManage, register, receive, rejectDeposit, cancelDeposit, myDeposits, officeQueue, list, get, update, dispose, itemHistory, remove };
}

module.exports = { createItemService };
