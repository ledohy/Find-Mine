const test = require('node:test');
const assert = require('node:assert/strict');
const { COLLEGES, SHARED_OFFICES } = require('../scripts/jbnu-colleges');

test('학과 데이터: 학과 이름 중복 없음, 캠퍼스·좌표 범위, 사무실 이름 중복 없음', () => {
  const names = COLLEGES.flatMap((c) => c.depts);
  assert.equal(new Set(names).size, names.length, '같은 학과가 두 번 들어가 있다');
  const offices = [...COLLEGES.filter((c) => c.office).map((c) => c.office), ...SHARED_OFFICES.map((o) => o.office)];
  assert.equal(new Set(offices).size, offices.length);
  for (const c of COLLEGES) {
    assert.ok(['전주', '익산'].includes(c.campus), c.college);
    assert.ok(c.depts.length > 0, c.college);
    if (c.office) {
      // 전주 덕진캠퍼스 / 익산 특성화캠퍼스 부근
      const jeonju = Math.abs(c.lat - 35.846) < 0.03 && Math.abs(c.lng - 127.131) < 0.03;
      const iksan = Math.abs(c.lat - 35.945) < 0.03 && Math.abs(c.lng - 126.955) < 0.03;
      assert.ok(c.campus === '전주' ? jeonju : iksan, `${c.college} 좌표가 캠퍼스 밖`);
    }
  }
});
