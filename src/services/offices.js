const { notFound, duplicate, invalidState } = require('../errors');
const { check, str, len, optLen } = require('../validate');
const { isUniqueViolation, transaction } = require('../db');

// 전주캠퍼스 대략 범위(지도 좌표 검사용)
const inCampusArea = (lat, lng) => lat > 35.7 && lat < 36.0 && lng > 127.0 && lng < 127.3;

function createOfficeService(db) {
  const row = (id) => db.prepare('SELECT * FROM offices WHERE id = ?').get(id);

  function get(id) {
    const o = row(id);
    if (!o) throw notFound('사무실');
    return o;
  }

  // 사무실 목록. 보관 중인 물품 수를 함께 돌려준다(지도 마커용).
  function list({ includeInactive = false } = {}) {
    const offices = db
      .prepare(
        `SELECT o.*, (SELECT COUNT(*) FROM items i WHERE i.office_id = o.id AND i.status = 'STORED') AS stored_count
         FROM offices o ${includeInactive ? '' : 'WHERE o.is_active = 1'} ORDER BY o.building, o.name`
      )
      .all();
    // 사무실별 분류 개수(지도 팝업용)
    const byCat = db
      .prepare(`SELECT office_id, category, COUNT(*) AS n FROM items WHERE status = 'STORED' GROUP BY office_id, category`)
      .all();
    for (const o of offices) {
      o.categories = Object.fromEntries(byCat.filter((r) => r.office_id === o.id).map((r) => [r.category, r.n]));
    }
    return offices;
  }

  function validate(b) {
    const lat = Number(b.lat);
    const lng = Number(b.lng);
    check([
      ['name', len(b.name, 1, 50), '사무실 이름을 1~50자로 입력하세요.'],
      ['building', len(b.building, 1, 50), '건물명을 입력하세요.'],
      ['room', optLen(b.room, 30), '호실은 30자 이하입니다.'],
      ['lat', Number.isFinite(lat) && inCampusArea(lat, lng), '지도 좌표(위도)가 캠퍼스 범위를 벗어났습니다.'],
      ['lng', Number.isFinite(lng) && inCampusArea(lat, lng), '지도 좌표(경도)가 캠퍼스 범위를 벗어났습니다.'],
      ['phone', optLen(b.phone, 30), '전화번호는 30자 이하입니다.'],
      ['hours', optLen(b.hours, 50), '운영 시간은 50자 이하입니다.'],
    ]);
    return { name: str(b.name), building: str(b.building), room: str(b.room), lat, lng, phone: str(b.phone), hours: str(b.hours) || '평일 09:00~18:00' };
  }

  function create(body) {
    const v = validate(body);
    try {
      const info = db
        .prepare('INSERT INTO offices (name, building, room, lat, lng, phone, hours) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(v.name, v.building, v.room, v.lat, v.lng, v.phone, v.hours);
      return row(info.lastInsertRowid);
    } catch (e) {
      if (isUniqueViolation(e)) throw duplicate('같은 이름의 사무실이 있습니다.');
      throw e;
    }
  }

  function update(id, body) {
    const cur = get(id);
    const v = validate({ ...cur, ...body });
    try {
      db.prepare('UPDATE offices SET name=?, building=?, room=?, lat=?, lng=?, phone=?, hours=? WHERE id=?')
        .run(v.name, v.building, v.room, v.lat, v.lng, v.phone, v.hours, id);
    } catch (e) {
      if (isUniqueViolation(e)) throw duplicate('같은 이름의 사무실이 있습니다.');
      throw e;
    }
    return get(id);
  }

  // 운영 중지: 보관·접수 대기·반환 예정 물품이 남아 있으면 거절(물품을 먼저 옮기거나 처리해야 함)
  function setActive(id, active) {
    return transaction(db, () => {
      get(id);
      if (!active) {
        const busy = db
          .prepare(`SELECT COUNT(*) AS n FROM items WHERE office_id = ? AND status IN ('DEPOSIT_REQUESTED','STORED','RESERVED')`)
          .get(id).n;
        if (busy > 0) throw invalidState(`처리 중인 물품 ${busy}건이 있어 운영을 중지할 수 없습니다.`);
      }
      db.prepare('UPDATE offices SET is_active = ? WHERE id = ?').run(active ? 1 : 0, id);
      return get(id);
    });
  }

  // 학과 목록(단과대학 순). 운영 중지된 사무실에 연결된 학과는 사무실 없음으로 보여 준다.
  function departments({ q } = {}) {
    const cond = [];
    const params = [];
    if (q) { cond.push('(d.name LIKE ? OR d.college LIKE ?)'); const like = `%${String(q).trim()}%`; params.push(like, like); }
    return db
      .prepare(
        `SELECT d.id, d.name, d.college, d.campus,
                CASE WHEN o.is_active = 1 THEN o.id END AS office_id,
                CASE WHEN o.is_active = 1 THEN o.name END AS office_name
         FROM departments d LEFT JOIN offices o ON o.id = d.office_id
         ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
         ORDER BY d.campus DESC, d.college, d.name`
      )
      .all(...params);
  }

  return { get, list, create, update, validate, setActive, departments };
}

module.exports = { createOfficeService };
