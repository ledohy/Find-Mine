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
const app = createApp({ db, jwtSecret: process.env.JWT_SECRET, jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h', log: process.env.LOG_REQUESTS !== 'false',
  kakaoJsKey: (process.env.KAKAO_JS_KEY || '').trim() });

// 0.0.0.0은 "모든 주소에서 받기"라는 뜻이라 브라우저 주소로는 열 수 없다. 접속 주소는 localhost로 안내한다.
app.listen(port, host, () => {
  const shown = ['0.0.0.0', '::'].includes(host) ? 'localhost' : host;
  console.log(`Find Mine 실행 중: http://${shown}:${port}`);
  if (shown !== host) console.log(`(외부에서는 http://<서버 IP>:${port} 로 접속)`);
});
