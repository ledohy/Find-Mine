const { transaction } = require('../db');
const { forbidden, notFound, invalidState } = require('../errors');
const { check, str, len, optLen } = require('../validate');
const { CATEGORIES, isValidDate } = require('../rules');

/**
 * 분실 신고: OPEN --찾음(연결된 소유 신청 수령 완료)--> RESOLVED,  OPEN --본인 종료--> CLOSED
 */
function createReportService(db, { today, history }) {
  const row = (id) => db.prepare('SELECT * FROM lost_reports WHERE id = ?').get(id);

  function load(user, id) {
    const r = row(id);
    if (!r) throw notFound('분실 신고');
    if (r.user_id !== user.id && user.role !== 'ADMIN') throw forbidden('본인의 분실 신고만 볼 수 있습니다.');
    return r;
  }

  function validate(b) {
    check([
      ['title', len(b.title, 1, 50), '무엇을 잃어버렸는지 1~50자로 입력하세요.'],
      ['category', CATEGORIES.includes(b.category), '분류를 선택하세요.'],
      ['lost_at', isValidDate(b.lost_at) && b.lost_at <= today(), '잃어버린 날짜는 오늘 이전이어야 합니다.'],
      ['lost_place', len(b.lost_place, 1, 100), '잃어버린 장소를 입력하세요.'],
      ['description', optLen(b.description, 500), '설명은 500자 이하입니다.'],
    ]);
    return { title: str(b.title), category: b.category, lost_at: b.lost_at, lost_place: str(b.lost_place), description: str(b.description) };
  }

  function create(user, body = {}) {
    const v = validate(body);
    return transaction(db, () => {
      const id = Number(
        db.prepare('INSERT INTO lost_reports (user_id, title, category, lost_at, lost_place, description) VALUES (?, ?, ?, ?, ?, ?)')
          .run(user.id, v.title, v.category, v.lost_at, v.lost_place, v.description).lastInsertRowid
      );
      history.add('REPORT', id, { action: 'REPORT', to: 'OPEN', actorId: user.id });
      return row(id);
    });
  }

  // 내 신고 목록. 찾는 중인 신고에는 지금 추천되는 습득물 수를 붙인다.
  function listMine(user) {
    return db
      .prepare('SELECT * FROM lost_reports WHERE user_id = ? ORDER BY id DESC')
      .all(user.id)
      .map((r) => ({ ...r, match_count: r.status === 'OPEN' ? matches(user, r.id).length : 0 }));
  }

  function get(user, id) {
    return { report: load(user, id), history: history.list('REPORT', id) };
  }

  // 본인, OPEN일 때만 수정
  function update(user, id, body = {}) {
    return transaction(db, () => {
      const r = load(user, id);
      if (r.user_id !== user.id) throw forbidden('본인의 분실 신고만 수정할 수 있습니다.');
      const v = validate({ ...r, ...body });
      if (r.status !== 'OPEN') throw invalidState('진행 중인 분실 신고만 수정할 수 있습니다.');
      db.prepare(
        `UPDATE lost_reports SET title=?, category=?, lost_at=?, lost_place=?, description=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`
      ).run(v.title, v.category, v.lost_at, v.lost_place, v.description, id);
      return row(id);
    });
  }

  // 본인 종료(다른 곳에서 찾았거나 더 찾지 않음)
  function close(user, id) {
    return transaction(db, () => {
      const r = load(user, id);
      if (r.user_id !== user.id) throw forbidden('본인의 분실 신고만 종료할 수 있습니다.');
      if (r.status !== 'OPEN') throw invalidState('이미 종료된 분실 신고입니다.');
      history.change('REPORT', r, 'CLOSED', user.id, 'CLOSE');
      return row(id);
    });
  }

  // 비슷한 습득물 추천: 같은 분류, 분실일 이후(~30일) 습득, 보관 중. 장소·이름 단어가 겹치면 위로.
  function matches(user, id) {
    const r = load(user, id);
    const until = new Date(Date.parse(r.lost_at + 'T00:00:00Z') + 30 * 86400000).toISOString().slice(0, 10);
    const rows = db
      .prepare(
        `SELECT i.id, i.title, i.category, i.found_place, i.found_at, i.public_desc, i.office_id,
                o.name AS office_name, o.building AS office_building
         FROM items i JOIN offices o ON o.id = i.office_id
         WHERE i.status = 'STORED' AND i.category = ? AND i.found_at >= ? AND i.found_at <= ?`
      )
      .all(r.category, r.lost_at, until);
    const words = `${r.title} ${r.lost_place}`.split(/\s+/).filter((w) => w.length >= 2);
    const score = (it) => words.filter((w) => `${it.title} ${it.found_place} ${it.public_desc}`.includes(w)).length;
    // 내가 이미 진행 중인 신청을 넣은 물품은 표시해 준다.
    const claimed = new Set(
      db.prepare(`SELECT item_id FROM claims WHERE user_id = ? AND status IN ('REQUESTED','APPROVED')`).all(r.user_id).map((x) => x.item_id)
    );
    return rows
      .map((it) => ({ ...it, score: score(it), already_claimed: claimed.has(it.id) }))
      .sort((a, b) => b.score - a.score || (a.found_at < b.found_at ? 1 : -1));
  }

  return { create, listMine, get, update, close, matches };
}

module.exports = { createReportService };
