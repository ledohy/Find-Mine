// 관리자 통계: 상태별 개수, 사무실별 보관 현황, 최근 7일 반환 건수
function createStatsService(db, { today }) {
  function summary() {
    const byStatus = (table) =>
      Object.fromEntries(db.prepare(`SELECT status, COUNT(*) AS n FROM ${table} GROUP BY status`).all().map((r) => [r.status, r.n]));
    const since = new Date(Date.parse(today() + 'T00:00:00Z') - 6 * 86400000).toISOString().slice(0, 10);
    return {
      items: byStatus('items'),
      claims: byStatus('claims'),
      reports: byStatus('lost_reports'),
      offices: db
        .prepare(
          `SELECT o.id, o.name,
                  SUM(i.status = 'STORED') AS stored, SUM(i.status = 'DEPOSIT_REQUESTED') AS waiting, SUM(i.status = 'RETURNED') AS returned
           FROM offices o LEFT JOIN items i ON i.office_id = o.id GROUP BY o.id ORDER BY stored DESC, o.name`
        )
        .all()
        .map((o) => ({ ...o, stored: o.stored || 0, waiting: o.waiting || 0, returned: o.returned || 0 })),
      returned_last_7_days: db
        .prepare(`SELECT COUNT(*) AS n FROM history WHERE action = 'RETURN' AND substr(created_at, 1, 10) >= ?`)
        .get(since).n,
    };
  }
  return { summary };
}

module.exports = { createStatsService };
