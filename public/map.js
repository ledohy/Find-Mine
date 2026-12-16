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

  let impl = window.L ? leaflet : null;
  return {
    get provider() { return impl ? impl.name : 'none'; },
    // box가 화면에 붙은 뒤 지도를 그린다. 지도를 쓸 수 없으면 안내 문구로 바꾼다.
    draw(box, opts, fn) {
      setTimeout(() => {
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
