require('./env');
const { openDb } = require('./db');
const { createApp } = require('./app');

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET 환경변수를 32자 이상으로 설정하세요(.env.example 참고).');
  process.exit(1);
}
const db = openDb(process.env.DB_PATH || './data/app.db');
const app = createApp({ db, jwtSecret: process.env.JWT_SECRET, jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h', log: process.env.LOG_REQUESTS !== 'false' });

app.listen(port, host, () => console.log(`JBNU 분실물 찾기 실행 중: http://${host}:${port}`));
