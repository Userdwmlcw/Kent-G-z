import { CONTAINER_COLOR, LIFECYCLE, URGENCY } from "@/lib/style";
import type { CategoryGroup, ContainerState, IssueLifecycle, IssueUrgency } from "@/lib/types";
import { LEAFLET_CSS, LEAFLET_JS } from "./leaflet-assets";
import { MARKER_ICON_BODY } from "./marker-icons";


export interface MapMarker {
  id: string;
  latitude: number;
  longitude: number;
  /** İşaretin HTML içeriği (aşağıdaki yardımcılarla üretilir) */
  html: string;
  width: number;
  height: number;
  /** "bottom": iğne ucu konumda; "center": rozet konumun ortasında */
  anchor: "bottom" | "center";
  z?: number;
  draggable?: boolean;
}

/** Harita WebView sayfası (Leaflet gömülü). React Native bağımlılığı yoktur; tarayıcıda da test edilebilir. */
export function mapPage(dark: boolean, center: { latitude: number; longitude: number }): string {
  const tiles = dark
    ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
    : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>${LEAFLET_CSS}
html,body,#m{margin:0;height:100%;background:${dark ? "#0b1220" : "#e5e7eb"}}
.leaflet-div-icon{background:none;border:none}
.leaflet-control-attribution{font-size:9px}
.me{width:14px;height:14px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 6px rgba(37,99,235,.25)}
</style></head><body><div id="m"></div>
<script>${LEAFLET_JS}</script>
<script>
(function(){
  var post=function(o){window.ReactNativeWebView.postMessage(JSON.stringify(o))};
  var map=L.map('m',{zoomControl:false,attributionControl:true}).setView([${center.latitude},${center.longitude}],13);
  var fails=0, fallback=false;
  var layer=L.tileLayer('${tiles}',{maxZoom:19,subdomains:'abcd',attribution:'© OpenStreetMap · © CARTO'}).addTo(map);
  layer.on('tileerror',function(){ if(++fails>6 && !fallback){ fallback=true; map.removeLayer(layer);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);} });
  var group=L.layerGroup().addTo(map), me=null;
  map.on('click',function(e){post({t:'press',lat:e.latlng.lat,lng:e.latlng.lng})});
  window.__set=function(list){
    group.clearLayers();
    list.forEach(function(k){
      var icon=L.divIcon({html:k.html,className:'',iconSize:[k.width,k.height],iconAnchor:[k.width/2,k.anchor==='bottom'?k.height:k.height/2]});
      var mk=L.marker([k.latitude,k.longitude],{icon:icon,draggable:!!k.draggable,zIndexOffset:k.z||0,keyboard:false});
      mk.on('click',function(ev){L.DomEvent.stopPropagation(ev);post({t:'marker',id:k.id})});
      mk.on('dragend',function(){var p=mk.getLatLng();post({t:'drag',id:k.id,lat:p.lat,lng:p.lng})});
      group.addLayer(mk);
    });
  };
  window.__fly=function(lat,lng,z){map.flyTo([lat,lng],z||map.getZoom(),{duration:.5})};
  window.__me=function(lat,lng){
    if(!me){me=L.marker([lat,lng],{icon:L.divIcon({html:'<div class="me"></div>',className:'',iconSize:[20,20],iconAnchor:[10,10]}),interactive:false,zIndexOffset:-100}).addTo(map)}
    else me.setLatLng([lat,lng]);
  };
  post({t:'ready'});
})();
</script></body></html>`;
}

// ── İşaret üreticileri ─────────────────────────────────────────────

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] ?? ch);

/** Pin: dolgu = yaşam döngüsü (ilk kez mavi, tekrar mor, çözüldü yeşil), halka = aciliyet */
export function issueMarker(i: { id: string; latitude: number; longitude: number; lifecycle: IssueLifecycle; urgency: IssueUrgency; group: CategoryGroup }): MapMarker {
  const fill = LIFECYCLE[i.lifecycle].color;
  const ring = i.urgency === "CRITICAL" || i.urgency === "HIGH" ? URGENCY[i.urgency].color : "#ffffff";
  const s = i.urgency === "CRITICAL" ? 34 : 30;
  const body = MARKER_ICON_BODY[i.lifecycle === "RECURRING" ? "RECURRING" : i.lifecycle === "RESOLVED" ? "RESOLVED" : i.group];
  const px = Math.round(s * 0.52);
  const glyph = `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const tip = ring === "#ffffff" ? fill : ring;
  const html =
    `<div style="display:flex;flex-direction:column;align-items:center">` +
    `<div style="width:${s}px;height:${s}px;border-radius:50%;background:${fill};border:3px solid ${ring};box-sizing:border-box;display:flex;align-items:center;justify-content:center;font-size:${Math.round(s * 0.42)}px;color:#fff;box-shadow:0 2px 4px rgba(0,0,0,.35)">${glyph}</div>` +
    `<div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:7px solid ${tip}"></div></div>`;
  return { id: i.id, latitude: i.latitude, longitude: i.longitude, html, width: s, height: s + 7, anchor: "bottom", z: (3 - URGENCY[i.urgency].rank) * 100 };
}

export function containerMarker(x: { id: string; latitude: number; longitude: number; fillPercent: number; state: ContainerState }, selected = false): MapMarker {
  const color = CONTAINER_COLOR[x.state];
  const html = `<div style="background:${color};color:#fff;font:800 11px system-ui;border:2px solid ${selected ? "#0f172a" : "#fff"};border-radius:8px;padding:2px 5px;text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.35)">%${esc(String(x.fillPercent))}</div>`;
  return { id: x.id, latitude: x.latitude, longitude: x.longitude, html, width: 44, height: 22, anchor: "center", z: selected ? 1000 : x.fillPercent };
}

/** Vatandaşın seçtiği nokta: kırmızı, sürüklenebilir iğne */
export function pickMarker(latitude: number, longitude: number): MapMarker {
  const html =
    `<div style="display:flex;flex-direction:column;align-items:center">` +
    `<div style="width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#dc2626;border:3px solid #fff;box-shadow:0 2px 4px rgba(0,0,0,.4)"></div></div>`;
  return { id: "__pick", latitude, longitude, html, width: 30, height: 36, anchor: "bottom", z: 5000, draggable: true };
}
