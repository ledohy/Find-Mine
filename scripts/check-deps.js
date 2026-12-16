// npm start / db:init 전에 의존성이 설치됐는지 확인하고, 없으면 원인을 바로 알려 준다.
for (const m of ['express', 'bcryptjs', 'jsonwebtoken']) {
  try { require.resolve(m); } catch {
    console.error(`필요한 패키지(${m})가 설치되어 있지 않습니다. 먼저 프로젝트 폴더에서 'npm install'을 실행하세요.`);
    process.exit(1);
  }
}
