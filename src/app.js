const path = require('path');
const express = require('express');
const { AppError, unauthorized, forbidden, badInput } = require('./errors');
const { todayKST, CATEGORIES } = require('./rules');
const { createAuthService } = require('./services/auth');
const { createOfficeService } = require('./services/offices');
const { createLoginLimiter } = require('./limiter');
const { createStatsService } = require('./services/stats');
const { createHistoryService } = require('./services/history');
const { createItemService } = require('./services/items');
const { createClaimService } = require('./services/claims');
const { createReportService } = require('./services/reports');

function createApp({ db, jwtSecret, jwtExpiresIn, today = todayKST, log = false, kakaoJsKey = '' } = {}) {
  if (!jwtSecret) throw new Error('jwtSecret이 필요합니다(JWT_SECRET 환경변수).');
  const auth = createAuthService(db, { jwtSecret, expiresIn: jwtExpiresIn, today });
  const offices = createOfficeService(db);
  const limiter = createLoginLimiter();
  const stats = createStatsService(db, { today });
  const history = createHistoryService(db);
  const items = createItemService(db, { today, history });
  const claims = createClaimService(db, { history });
  const reports = createReportService(db, { today, history });
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20kb' }));

  // 요청 로그: 메서드 경로 상태 처리시간(ms). 테스트에서는 끈다.
  if (log) {
    app.use('/api', (req, res, next) => {
      const t0 = Date.now();
      res.on('finish', () => console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - t0}ms`));
      next();
    });
  }

  // 기본 보안 헤더
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      // 카카오맵 SDK는 요청의 Referer(출처)로 등록 도메인을 확인하므로 다른 사이트에도 출처까지만은 보낸다.
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    next();
  });

  // 인증: Authorization: Bearer <JWT> 검증 후 sub로 DB에서 사용자를 다시 읽는다.
  app.use((req, _res, next) => {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    req.user = m ? auth.userFromToken(m[1]) : null;
    next();
  });

  // 상태를 바꾸는 API는 JSON 요청만 허용한다.
  app.use('/api', (req, _res, next) => {
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && !req.is('application/json')) {
      return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type: application/json 요청만 허용합니다.'));
    }
    next();
  });

  // 권한 검사 미들웨어: 로그인 필수(401) → 역할(403)
  const login = (req, _res, next) => (req.user ? next() : next(unauthorized()));
  const role = (...roles) => (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
  // 경로의 :id를 양의 정수로 바꾼다.
  const id = (req, name = 'id') => {
    const n = Number(req.params[name]);
    if (!Number.isInteger(n) || n <= 0) throw badInput('잘못된 ID입니다.');
    return n;
  };
  const body = (req) => req.body || {};

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  // ---- 인증 ----
  app.post('/api/auth/password', login, (req, res) => {
    auth.changePassword(req.user.id, body(req));
    res.json({ ok: true });
  });
  // 화면 설정: 카카오맵 JavaScript 키(브라우저에서 쓰는 공개용 키, 등록 도메인에서만 동작). 없으면 화면이 OpenStreetMap을 쓴다.
  app.get('/api/config', (_req, res) => res.json({ map: kakaoJsKey ? { provider: 'kakao', kakaoJsKey } : { provider: 'osm' } }));
  app.get('/api/auth/me', (req, res) => res.json({ user: req.user, today: today(), categories: CATEGORIES }));
  app.post('/api/auth/login', (req, res) => {
    const key = String(body(req).id || '').trim().toLowerCase();
    limiter.check(key);
    try {
      const result = auth.login(body(req));
      limiter.reset(key);
      res.json(result);
    } catch (e) {
      if (e.status === 401) limiter.fail(key);
      throw e;
    }
  });
  app.post('/api/auth/signup', (req, res) => res.status(201).json({ user: auth.signup(body(req)) }));

  // ---- 사용자 관리(관리자) ----
  app.get('/api/admin/users', role('ADMIN'), (req, res) => res.json({ users: auth.listUsers(req.query) }));
  app.patch('/api/admin/users/:id/role', role('ADMIN'), (req, res) =>
    res.json({ user: auth.setRole(req.user.id, id(req), body(req)) })
  );

  // ---- 학부사무실 ----
  app.get('/api/departments', login, (req, res) => res.json({ departments: offices.departments(req.query) }));
  app.get('/api/offices', login, (req, res) =>
    res.json({ offices: offices.list({ includeInactive: req.user.role === 'ADMIN' && req.query.all === '1' }) })
  );
  app.get('/api/offices/:id', login, (req, res) => res.json({ office: offices.get(id(req)) }));
  app.post('/api/offices', role('ADMIN'), (req, res) => res.status(201).json({ office: offices.create(body(req)) }));
  app.patch('/api/offices/:id', role('ADMIN'), (req, res) => res.json({ office: offices.update(id(req), body(req)) }));

  // ---- 습득물 ----
  app.post('/api/items/deposits', role('USER'), (req, res) => res.status(201).json({ item: items.deposit(req.user, body(req)) }));

  app.post('/api/items', role('STAFF', 'ADMIN'), (req, res) => res.status(201).json({ item: items.register(req.user, body(req)) }));

  app.post('/api/items/:id/receive', role('STAFF', 'ADMIN'), (req, res) => res.json({ item: items.receive(req.user, id(req), body(req)) }));

  app.post('/api/items/:id/reject-deposit', role('STAFF', 'ADMIN'), (req, res) =>
    res.json({ item: items.rejectDeposit(req.user, id(req), body(req).reason) })
  );

  app.get('/api/items/deposits/me', role('USER'), (req, res) => res.json({ items: items.myDeposits(req.user) }));
  app.post('/api/items/:id/cancel-deposit', role('USER'), (req, res) => res.json({ item: items.cancelDeposit(req.user, id(req)) }));

  app.get('/api/office/items', role('STAFF', 'ADMIN'), (req, res) => res.json({ items: items.officeQueue(req.user, req.query) }));

  app.get('/api/items', login, (req, res) => res.json({ items: items.list(req.user, req.query) }));

  app.get('/api/items/:id', login, (req, res) => res.json({ item: items.get(req.user, id(req)) }));

  app.patch('/api/items/:id', role('STAFF', 'ADMIN'), (req, res) => res.json({ item: items.update(req.user, id(req), body(req)) }));

  app.post('/api/items/:id/dispose', role('STAFF', 'ADMIN'), (req, res) => res.json({ item: items.dispose(req.user, id(req), body(req).reason) }));

  app.get('/api/items/:id/history', login, (req, res) => res.json({ history: items.itemHistory(req.user, id(req)) }));

  // ---- 소유 신청 ----
  app.post('/api/items/:id/claims', role('USER'), (req, res) =>
    res.status(201).json({ claim: claims.create(req.user, id(req), body(req)) })
  );

  app.get('/api/claims/me', role('USER'), (req, res) => res.json({ claims: claims.listMine(req.user) }));

  app.post('/api/claims/:id/cancel', role('USER'), (req, res) => res.json({ claim: claims.cancel(req.user, id(req)) }));

  app.patch('/api/claims/:id', role('USER'), (req, res) => res.json({ claim: claims.update(req.user, id(req), body(req)) }));

  app.get('/api/claims', role('STAFF', 'ADMIN'), (req, res) => res.json({ claims: claims.listForStaff(req.user, req.query) }));
  app.get('/api/claims/:id', login, (req, res) => res.json(claims.get(req.user, id(req))));

  app.post('/api/claims/:id/approve', role('STAFF', 'ADMIN'), (req, res) => res.json(claims.approve(req.user, id(req))));

  app.post('/api/claims/:id/reject', role('STAFF', 'ADMIN'), (req, res) => res.json({ claim: claims.reject(req.user, id(req), body(req).reason) }));

  app.post('/api/claims/:id/complete', role('STAFF', 'ADMIN'), (req, res) => res.json({ claim: claims.complete(req.user, id(req)) }));

  app.post('/api/claims/:id/revoke', role('STAFF', 'ADMIN'), (req, res) => res.json({ claim: claims.revoke(req.user, id(req), body(req).reason) }));

  app.delete('/api/items/:id', role('STAFF', 'ADMIN'), (req, res) => {
    items.remove(req.user, id(req));
    res.status(204).end();
  });

  app.post('/api/offices/:id/deactivate', role('ADMIN'), (req, res) => res.json({ office: offices.setActive(id(req), false) }));
  app.post('/api/offices/:id/activate', role('ADMIN'), (req, res) => res.json({ office: offices.setActive(id(req), true) }));

  // ---- 분실 신고 ----
  app.post('/api/reports', role('USER'), (req, res) => res.status(201).json({ report: reports.create(req.user, body(req)) }));
  app.get('/api/reports/me', role('USER'), (req, res) => res.json({ reports: reports.listMine(req.user) }));

  app.get('/api/reports/:id', login, (req, res) => res.json(reports.get(req.user, id(req))));
  app.patch('/api/reports/:id', role('USER'), (req, res) => res.json({ report: reports.update(req.user, id(req), body(req)) }));
  app.post('/api/reports/:id/close', role('USER'), (req, res) => res.json({ report: reports.close(req.user, id(req)) }));

  app.get('/api/reports/:id/matches', login, (req, res) => res.json({ items: reports.matches(req.user, id(req)) }));

  // ---- 통계(관리자) ----
  app.get('/api/admin/stats', role('ADMIN'), (_req, res) => res.json(stats.summary()));

  app.use('/api', (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', '없는 API입니다.')));

  // ---- 화면(정적 파일) ----
  app.use(express.static(path.join(__dirname, '..', 'public')));
  // 지도 라이브러리(Leaflet)는 npm 패키지에서 직접 제공해 외부 CDN에 의존하지 않는다.
  app.use('/vendor/leaflet', express.static(path.join(__dirname, '..', 'node_modules', 'leaflet', 'dist')));

  // 오류 처리: AppError는 해당 상태 코드로, 그 밖의 오류는 500으로 응답한다.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      const error = { code: err.code, message: err.message };
      if (err.fields) error.fields = err.fields;
      return res.status(err.status).json({ error });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'TOO_LARGE', message: '요청 본문이 너무 큽니다(최대 20KB).' } });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'BAD_INPUT', message: '요청 본문이 올바른 JSON이 아닙니다.' } });
    }
    console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: '서버 오류가 발생했습니다. 변경 사항은 저장되지 않았습니다.' } });
  });

  return app;
}

module.exports = { createApp };
