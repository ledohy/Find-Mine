# 카카오맵 설정

`KAKAO_JS_KEY`가 비어 있으면 OpenStreetMap(Leaflet) 지도를 씁니다. 카카오맵을 쓰려면 아래 순서대로 설정합니다.

1. [Kakao Developers](https://developers.kakao.com) → **내 애플리케이션 → 애플리케이션 추가하기**로 앱을 만듭니다.
2. 앱 관리 페이지의 **[카카오맵] → [사용 설정]**에서 **상태를 ON**으로 바꿉니다. 꺼져 있으면 지도가 나오지 않습니다.
3. **앱 키**에서 **JavaScript 키**를 복사합니다. REST API 키가 아닙니다.
4. JavaScript 키의 **JavaScript SDK 도메인**(콘솔에 따라 [플랫폼] → Web 사이트 도메인)에 접속 주소를 등록합니다.
   - 로컬: `http://localhost:3000`
   - 배포: `http://<JCloud 주소>:<포트>` (배포 후 추가)
5. `.env`에 `KAKAO_JS_KEY=복사한키`를 적고 서버를 다시 시작합니다.

## 동작 방식

- 서버는 `GET /api/config`로 키를 화면에 내려주고, 화면(`public/map.js`)이 카카오맵 SDK를 `autoload=false`로 불러옵니다.
- JavaScript 키는 브라우저에 노출되는 공개용 키이고, 등록한 도메인에서만 동작합니다. 그래도 저장소에는 넣지 않고 `.env`로만 설정합니다.
- 카카오는 요청의 Referer로 도메인을 확인하므로 서버의 `Referrer-Policy`는 `strict-origin-when-cross-origin`입니다.
- 키가 틀렸거나 도메인이 등록되지 않아 SDK를 못 불러오면(6초 제한) 자동으로 OpenStreetMap으로 표시하고 브라우저 콘솔에 안내를 남깁니다.
