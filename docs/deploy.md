# JCloud 배포 안내

1. JCloud 콘솔에서 Ubuntu 인스턴스를 만들고 SSH로 접속합니다.
2. Node.js 24 설치(내장 `node:sqlite` 사용, 빌드 도구 불필요)
   ```bash
   sudo apt-get update && sudo apt-get install -y git
   curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
   sudo apt-get install -y nodejs && node -v
   ```
3. 코드 받기와 설치
   ```bash
   git clone https://github.com/ledohy/Find-Mine.git && cd Find-Mine
   npm ci --omit=dev
   ```
4. 환경변수(서버에만 두고 저장소에 올리지 않음)
   ```bash
   cp .env.example .env
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # → JWT_SECRET
   nano .env   # PORT, JWT_SECRET, ADMIN_PASSWORD, SEED_PASSWORD
   ```
5. DB 초기화: `npm run db:seed`
6. 상시 실행(재부팅 후 자동 시작)
   ```bash
   sudo npm install -g pm2
   pm2 start ecosystem.config.js
   pm2 save && pm2 startup      # 출력되는 sudo 명령을 그대로 실행
   ```
7. JCloud 콘솔의 포트 포워딩(보안 그룹)에서 외부 포트를 `.env`의 `PORT`로 연결하고,
   다른 컴퓨터 브라우저에서 `http://<외부 주소>:<외부 포트>` 접속을 확인합니다.
8. 업데이트: `git pull && npm ci --omit=dev && pm2 restart find-mine`
9. 로그 확인: `pm2 logs find-mine` (요청 로그: 시각 메서드 경로 상태 처리시간)

## 백업

SQLite 파일 하나(`DB_PATH`)가 전체 데이터입니다. 서버를 멈추지 않고 백업하려면:
```bash
sqlite3 data/app.db ".backup data/backup-$(date +%F).db"
```
