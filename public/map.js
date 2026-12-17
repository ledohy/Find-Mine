'use strict';
// 지도 어댑터: 화면 코드는 MapKit만 쓰고, 실제 지도(OpenStreetMap/Leaflet 또는 카카오맵)는 여기서 고른다.
// 쓰는 기능: 지도 만들기, 여러 지점에 맞추기, 숫자 마커+팝업, 이름표 마커, 작은 점, 클릭해서 좌표 고르기.

const MapKit = (() => {
  // ---------- OpenStreetMap (Leaflet) ----------
  const leaflet = {
    name: 'osm',
    create(box, { center, spot = false, scroll = true }) {
      const map = L.map(box, { scrollWheelZoom: scroll }).setView(center, spot ? 17 : 16);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map);
      return map;
    },
    fit(map, points) {
      if (points.length) map.fitBounds(points, { padding: [40, 40], maxZoom: 17 });
    },
    countPin(map, { lat, lng, n, title, popup }) {
      const icon = L.divIcon({ className: 'pin' + (n ? '' : ' zero'), html: `<span>${n}</span>`, iconSize: [34, 34] });
      L.marker([lat, lng], { icon, title }).addTo(map).bindPopup(popup);
    },
    label(map, { lat, lng, text }) {
      L.marker([lat, lng], { title: text }).addTo(map).bindTooltip(text, { permanent: true, direction: 'top' });
    },
    dot(map, { lat, lng, title }) {
      L.circleMarker([lat, lng], { radius: 6 }).addTo(map).bindTooltip(title);
    },
    onPick(map, cb) {
      let marker = null;
      map.on('click', (e) => {
        if (marker) marker.setLatLng(e.latlng); else marker = L.marker(e.latlng).addTo(map);
        cb(e.latlng.lat, e.latlng.lng);
      });
    },
  };

  // ---------- 카카오맵 ----------
  const level = (spot) => (spot ? 2 : 4); // 카카오맵은 숫자가 작을수록 확대
  const kakaoImpl = {
    name: 'kakao',
    create(box, { center, spot = false, scroll = true }) {
      const k = kakao.maps;
      const map = new k.Map(box, { center: new k.LatLng(center[0], center[1]), level: level(spot) });
      map.__box = box;

      map.addControl(new k.ZoomControl(), k.ControlPosition.RIGHT);
      if (!scroll) map.setZoomable(false);
      return map;
    },
    fit(map, points) {
      if (!points.length) return;
      const b = new kakao.maps.LatLngBounds();
      for (const [lat, lng] of points) b.extend(new kakao.maps.LatLng(lat, lng));
      map.setBounds(b, 60, 60, 60, 60);
    },
    // 숫자 마커(CustomOverlay). 누르면 그 위에 팝업을 띄우고, 지도에는 팝업이 하나만 열린다.
    countPin(map, { lat, lng, n, title, popup }) {
      const k = kakao.maps;
      const pos = new k.LatLng(lat, lng);
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'pin kakao' + (n ? '' : ' zero');
      pin.title = title;
      pin.innerHTML = `<span>${Number(n)}</span>`;
      new k.CustomOverlay({ map, position: pos, content: pin, yAnchor: 0.5, zIndex: 2 });
      const close = document.createElement('button');
      close.type = 'button'; close.className = 'kpop-close'; close.textContent = '×'; close.setAttribute('aria-label', '닫기');
      const box = document.createElement('div');
      box.className = 'kpop';
      box.append(close, popup);
      const overlay = new k.CustomOverlay({ position: pos, content: box, yAnchor: 1.25, zIndex: 3 });
      close.addEventListener('click', () => overlay.setMap(null));
      pin.addEventListener('click', () => {
        if (map.__openPopup) map.__openPopup.setMap(null);
        overlay.setMap(map);
        map.__openPopup = overlay;
        // 팝업이 지도 테두리 밖으로 나가 잘리면 그만큼 지도를 옮겨 팝업 전체가 보이게 한다.
        requestAnimationFrame(() => {
          const m = map.__box.getBoundingClientRect();
          const p = box.getBoundingClientRect();
          const gap = 12;
          let dx = 0;
          let dy = 0;
          if (p.top < m.top + gap) dy = p.top - (m.top + gap);
          else if (p.bottom > m.bottom - gap) dy = p.bottom - (m.bottom - gap);
          if (p.left < m.left + gap) dx = p.left - (m.left + gap);
          else if (p.right > m.right - gap) dx = p.right - (m.right - gap);
          if (dx || dy) map.panBy(dx, dy);
        });
      });
    },
    // 기본 마커 + 위에 이름표(상세 화면의 보관 위치)
    label(map, { lat, lng, text }) {
      const k = kakao.maps;
      const pos = new k.LatLng(lat, lng);
      new k.Marker({ map, position: pos, title: text });
      const tag = document.createElement('div');
      tag.className = 'ktag';
      tag.textContent = text;
      new k.CustomOverlay({ map, position: pos, content: tag, yAnchor: 2.6 });
    },
    // 이미 등록된 사무실을 작은 점으로 표시(관리자 좌표 고르기 화면)
    dot(map, { lat, lng, title }) {
      const d = document.createElement('div');
      d.className = 'kdot';
      d.title = title;
      new kakao.maps.CustomOverlay({ map, position: new kakao.maps.LatLng(lat, lng), content: d, yAnchor: 0.5 });
    },
    // 지도를 누른 곳에 마커를 옮기고 좌표를 알려 준다.
    onPick(map, cb) {
      const k = kakao.maps;
      const marker = new k.Marker();
      k.event.addListener(map, 'click', (e) => {
        marker.setPosition(e.latLng);
        marker.setMap(map);
        cb(e.latLng.getLat(), e.latLng.getLng());
      });
    },
  };

  // 카카오맵 SDK를 불러온다. 키가 틀렸거나 도메인이 등록되지 않아 실패하면 OpenStreetMap을 쓴다.
  function loadKakao(key) {
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false`;
      const fail = () => resolve(false);
      const timer = setTimeout(fail, 6000);
      s.onload = () => {
        if (!window.kakao || !kakao.maps) { clearTimeout(timer); fail(); return; }
        kakao.maps.load(() => { clearTimeout(timer); resolve(true); });
      };
      s.onerror = () => { clearTimeout(timer); fail(); };
      document.head.append(s);
    });
  }

  let impl = window.L ? leaflet : null;
  let ready = Promise.resolve();
  return {
    get provider() { return impl ? impl.name : 'none'; },
    // 서버 설정(/api/config)의 map 값으로 지도 종류를 정한다.
    init(cfg) {
      if (cfg && cfg.provider === 'kakao' && cfg.kakaoJsKey) {
        ready = loadKakao(cfg.kakaoJsKey).then((ok) => {
          if (ok) impl = kakaoImpl;
          else console.warn('카카오맵을 불러오지 못해 OpenStreetMap으로 표시합니다. 키와 등록 도메인을 확인하세요.');
        });
      }
      return ready;
    },
    // box가 화면에 붙은 뒤 지도를 그린다. 지도를 쓸 수 없으면 안내 문구로 바꾼다.
    draw(box, opts, fn) {
      setTimeout(async () => {
        await ready;
        // 화면 코드가 지도를 만든 뒤에도 다른 API를 기다리느라 아직 화면에 붙이지 않았을 수 있다.
        // 크기가 0인 상자에 지도를 만들면 타일·로고가 상자 밖에 그려지므로, 붙고 크기가 생길 때까지 기다린다(최대 5초).
        const t0 = Date.now();
        while (!(box.isConnected && box.clientWidth > 0 && box.clientHeight > 0)) {
          if (Date.now() - t0 > 5000) return;
          await new Promise((r) => requestAnimationFrame(r));
        }
        if (!impl) { box.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: '지도를 불러오지 못했습니다.' })); return; }
        const map = impl.create(box, opts);
        fn({
          fit: (pts) => impl.fit(map, pts),
          countPin: (o) => impl.countPin(map, o),
          label: (o) => impl.label(map, o),
          dot: (o) => impl.dot(map, o),
          onPick: (cb) => impl.onPick(map, cb),
        });
      }, 0);
      return box;
    },
  };
})();
