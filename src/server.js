require('./env');
const { createApp } = require('./app');

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
const app = createApp();

app.listen(port, host, () => console.log(`JBNU 분실물 찾기 실행 중: http://${host}:${port}`));
