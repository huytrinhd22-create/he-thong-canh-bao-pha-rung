const express = require("express");

const app = express();
const PORT = process.env.PORT || 10000;

const ONLY_ALERT_IN_HISTORY = true;
const ALERT_THRESHOLD = 70.0;
const MAX_HISTORY_ITEMS = 100;
const ESP_OFFLINE_AFTER_MS = 120000; // 2 phut (120.000 ms) khong co goi tin moi -> coi nhu ESP32 mat ket noi

app.use(express.json({ limit: "64kb" }));

let latestTelemetry = {
  device: "esp32s3-a7680c",
  status: "Đang chờ tín hiệu kết nối từ ESP32-S3...",
  alert: false,
  chainsaw_avg: 0.0,
  gps_valid: false,
  lat: 0.0,
  lng: 0.0,
  sat: 0,
  dht_valid: false,
  temp: 0.0,
  hum: 0.0,
  seq: 0,
  updated_at: null,
  updated_at_vi: null
};

let latestAlert = null;
let alertCount = 0;
let historyLogs = [];

function toFiniteNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function stripParens(str) {
  return String(str || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
}

function isChainsawAlertPacket(body, chainsawAvg) {
  if (Boolean(body.alert)) return true;
  if (chainsawAvg >= ALERT_THRESHOLD) return true;
  const st = String(body.status || "").toLowerCase();
  return (
    st.includes("phát hiện máy cưa") ||
    st.includes("phat hien may cua") ||
    st.includes("cảnh báo") ||
    st.includes("canh bao") ||
    st.includes("alert") ||
    st.includes("máy cưa") ||
    st.includes("may cua")
  );
}

app.post("/api/update", (req, res) => {
  console.log("[POST /api/update] Received:", JSON.stringify(req.body));

  const body = req.body || {};
  const nowIso = new Date().toISOString();
  const nowVi = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const chainsawAvg = toFiniteNumber(body.chainsaw_avg, 0);
  const isAlert = isChainsawAlertPacket(body, chainsawAvg);
  const nextSeq = Math.max(0, Math.floor(toFiniteNumber(body.seq, latestTelemetry.seq + 1)));

  const rawStatus = typeof body.status === "string" && body.status.trim()
    ? body.status.trim()
    : "PHÁT HIỆN MÁY CƯA";
  const cleanAlertStatus = stripParens(rawStatus) || "PHÁT HIỆN MÁY CƯA";

  latestTelemetry = {
    device: typeof body.device === "string" && body.device.trim() ? body.device.trim() : "esp32s3-a7680c",
    status: isAlert
      ? cleanAlertStatus
      : "Môi trường bình thường (đang theo dõi DHT11 & GPS)",
    alert: isAlert,
    chainsaw_avg: chainsawAvg,
    gps_valid: Boolean(body.gps_valid),
    lat: toFiniteNumber(body.lat, 0),
    lng: toFiniteNumber(body.lng, 0),
    sat: Math.max(0, Math.floor(toFiniteNumber(body.sat, 0))),
    dht_valid: Boolean(body.dht_valid),
    temp: toFiniteNumber(body.temp, 0),
    hum: toFiniteNumber(body.hum, 0),
    seq: nextSeq,
    updated_at: nowIso,
    updated_at_vi: nowVi
  };

  let storedInHistory = false;

  if (!ONLY_ALERT_IN_HISTORY || isAlert) {
    if (isAlert) {
      alertCount += 1;
      latestAlert = { ...latestTelemetry, alert_count: alertCount };
    }

    historyLogs.unshift({
      seq: latestTelemetry.seq,
      time: nowVi,
      status: latestTelemetry.status,
      alert: isAlert,
      chainsaw_avg: latestTelemetry.chainsaw_avg,
      gps_valid: latestTelemetry.gps_valid,
      lat: latestTelemetry.lat,
      lng: latestTelemetry.lng,
      sat: latestTelemetry.sat,
      dht_valid: latestTelemetry.dht_valid,
      temp: latestTelemetry.temp,
      hum: latestTelemetry.hum
    });

    if (historyLogs.length > MAX_HISTORY_ITEMS) {
      historyLogs.length = MAX_HISTORY_ITEMS;
    }
    storedInHistory = true;
  }

  res.status(200).json({
    ok: true,
    alert: isAlert,
    stored_in_history: storedInHistory,
    seq: latestTelemetry.seq,
    alert_count: alertCount
  });
});

app.get("/api/status", (req, res) => {
  const nowMs = Date.now();
  const lastMs = latestTelemetry.updated_at ? Date.parse(latestTelemetry.updated_at) : 0;
  const elapsedMs = lastMs > 0 ? Math.max(0, nowMs - lastMs) : null;
  const espOnline = elapsedMs !== null && elapsedMs <= ESP_OFFLINE_AFTER_MS;

  res.json({
    server_now_ms: nowMs,
    offline_after_ms: ESP_OFFLINE_AFTER_MS,
    esp_online: espOnline,
    elapsed_ms: elapsedMs,
    latest: latestTelemetry,
    latest_alert: latestAlert,
    alert_count: alertCount,
    history: historyLogs
  });
});

app.post("/api/clear", (req, res) => {
  historyLogs = [];
  latestAlert = null;
  alertCount = 0;
  res.json({ ok: true });
});

app.get("/", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(
    "<!DOCTYPE html>" +
    "<html lang='vi'>" +
    "<head>" +
    "<meta charset='UTF-8' />" +
    "<meta name='viewport' content='width=device-width, initial-scale=1.0' />" +
    "<title>Giám Sát Phát Hiện Máy Cưa (Edge AI + 4G + GPS)</title>" +
    "<style>" +
    ":root{--bg:#0b111e;--card:#121b2e;--card2:#172238;--border:#243352;--text:#e6edf7;--muted:#8fa1bf;--ok:#10b981;--warn:#ef4444;--off:#f59e0b;--accent:#38bdf8}" +
    "*{box-sizing:border-box;margin:0;padding:0}" +
    "body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--text);padding:20px}" +
    ".wrap{max-width:1160px;margin:0 auto}" +
    ".hdr{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:18px}" +
    ".title{font-size:20px;font-weight:700}" +
    ".sub{font-size:13px;color:var(--muted)}" +
    ".badge{display:inline-flex;align-items:center;gap:8px;background:var(--card);border:1px solid var(--border);padding:7px 12px;border-radius:999px;font-size:13px;font-weight:600}" +
    ".badge.offline{border-color:rgba(245,158,11,0.55);background:rgba(245,158,11,0.12);color:#fcd34d}" +
    ".dot{width:9px;height:9px;border-radius:50%;background:var(--ok)}" +
    ".banner{background:var(--card);border:1px solid var(--border);border-left:5px solid var(--ok);border-radius:12px;padding:16px 18px;margin-bottom:16px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px}" +
    ".banner.alert{border-left-color:var(--warn);background:rgba(239,68,68,0.15)}" +
    ".banner.offline{border-left-color:var(--off);background:rgba(245,158,11,0.12)}" +
    ".tag{display:inline-block;font-size:11px;font-weight:700;padding:4px 10px;border-radius:6px;background:rgba(16,185,129,0.15);color:var(--ok);margin-bottom:6px}" +
    ".banner.alert .tag{background:rgba(239,68,68,0.25);color:#fca5a5}" +
    ".banner.offline .tag{background:rgba(245,158,11,0.25);color:#fcd34d}" +
    ".st{font-size:17px;font-weight:600}" +
    ".meta{font-size:12px;color:var(--muted);margin-top:4px}" +
    ".off-note{font-size:12px;color:#fcd34d;margin-top:6px}" +
    ".dev{text-align:right;font-size:13px;color:var(--muted)}" +
    ".dev strong{display:block;color:var(--text);font-size:14px}" +
    ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin-bottom:18px}" +
    ".card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:16px}" +
    ".card.stale{opacity:.72;border-style:dashed}" +
    ".clbl{font-size:12px;color:var(--muted);text-transform:uppercase;margin-bottom:8px}" +
    ".cval{font-size:24px;font-weight:700;margin-bottom:6px}" +
    ".csub{font-size:12px;color:var(--muted)}" +
    ".bar{height:8px;background:var(--card2);border-radius:999px;overflow:hidden;margin:8px 0}" +
    ".fill{height:100%;width:0;background:var(--accent);transition:width .25s}" +
    ".btn{display:inline-flex;align-items:center;gap:6px;background:var(--card2);color:var(--text);border:1px solid var(--border);padding:7px 12px;border-radius:8px;font-size:12px;cursor:pointer;text-decoration:none;margin-top:8px}" +
    ".btn:hover{border-color:var(--accent);color:var(--accent)}" +
    ".map-box{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:14px;margin-bottom:18px}" +
    ".map-hdr{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px;flex-wrap:wrap}" +
    ".map-frame{width:100%;height:300px;border:0;border-radius:8px;background:#0f172a;display:none}" +
    ".map-empty{height:120px;display:flex;align-items:center;justify-content:center;background:var(--card2);border-radius:8px;color:var(--muted);font-size:13px;text-align:center;padding:12px}" +
    ".h-hdr{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}" +
    ".tbl-wrap{background:var(--card);border:1px solid var(--border);border-radius:12px;overflow-x:auto}" +
    "table{width:100%;border-collapse:collapse;font-size:13px}" +
    "th,td{padding:11px 14px;text-align:left;border-bottom:1px solid var(--border);white-space:nowrap}" +
    "th{background:var(--card2);color:var(--muted);font-size:12px}" +
    ".warn{color:#f87171;font-weight:700}" +
    "</style>" +
    "</head>" +
    "<body>" +
    "<div class='wrap'>" +
    "<div class='hdr'>" +
    "<div><div class='title'> GIÁM SÁT PHÁT HIỆN MÁY CƯA </div><div class='sub'>Trạm nút cảm biến ESP32-S3 • INMP441 • DHT11 • NEO-6M • SIM A7680C</div></div>" +
    "<div class='badge' id='topBadge'><span class='dot' id='dot'></span><span id='liveTxt'>Đang kiểm tra kết nối...</span></div>" +
    "</div>" +
    "<div class='banner' id='banner'>" +
    "<div><span class='tag' id='tag'>ĐANG KIỂM TRA</span><div class='st' id='stTxt'>Đang chờ tín hiệu từ trạm giám sát...</div><div class='meta' id='updTxt'>Cập nhật lúc: Chưa có dữ liệu</div><div class='off-note' id='offNote' style='display:none'></div></div>" +
    "<div class='dev'><span>Mã thiết bị</span><strong id='devId'>esp32s3-a7680c</strong><span id='hbTxt'>Chưa có nhịp 4G</span></div>" +
    "</div>" +
    "<div class='grid'>" +
    "<div class='card' id='cardAi'><div class='clbl'>Độ tin cậy máy cưa </div><div class='cval' id='aiVal'>0.0%</div><div class='bar'><div class='fill' id='aiBar'></div></div><div class='csub'>Ngưỡng phát hiện máy cưa: ≥ 70.0% (tối thiểu 3/5 mẫu)</div></div>" +
    "<div class='card' id='cardDht'><div class='clbl'>Nhiệt độ & Độ ẩm (DHT11)</div><div class='cval' id='dhtVal'>-- °C / -- %</div><div class='csub' id='dhtSub'>Cập nhật liên tục theo từng gói tin 4G</div></div>" +
    "<div class='card' id='cardGps'><div class='clbl'>Định vị vệ tinh GPS (NEO-6M)</div><div class='cval' id='gpsVal' style='font-size:19px'>Chưa định vị (NOFIX)</div><div class='csub' id='gpsSub'>Số vệ tinh: 0</div><a class='btn' id='mapBtn' href='#' target='_blank' rel='noopener' style='display:none'>📍 Mở Google Maps</a></div>" +
    "<div class='card'><div class='clbl'>Gói tin phát hiện máy cưa</div><div class='cval' id='seqVal'>#0</div><div class='csub' id='seqSub'>Chỉ lưu gói tin phát hiện máy cưa</div></div>" +
    "</div>" +
    "<div class='map-box'>" +
    "<div class='map-hdr'><h3>📍 Bản đồ vị trí trạm giám sát (Google Maps)</h3><span class='csub' id='mapCoordTxt'>Chưa có tọa độ FIX</span></div>" +
    "<div class='map-empty' id='mapEmpty'>Đang chờ tín hiệu GPS khóa vị trí (FIX) để hiển thị bản đồ trực tiếp...</div>" +
    "<iframe class='map-frame' id='mapFrame' loading='lazy' referrerpolicy='no-referrer-when-downgrade'></iframe>" +
    "</div>" +
    "<div class='h-hdr'><h3>Lịch sử phát hiện máy cưa qua 4G</h3><button class='btn' id='clearBtn' type='button'>Xóa lịch sử</button></div>" +
    "<div class='tbl-wrap'><table><thead><tr><th>#SEQ</th><th>THỜI GIAN</th><th>TRẠNG THÁI</th><th>AI TB</th><th>NHIỆT / ẨM</th><th>TỌA ĐỘ GOOGLE MAPS</th></tr></thead><tbody id='tbody'><tr><td colspan='6' style='text-align:center;color:#8fa1bf'>Chưa có gói tin phát hiện máy cưa nào được ghi nhận</td></tr></tbody></table></div>" +
    "</div>" +
    "<script>" +
    "var lastMapKey='';" +
    "function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;');}" +
    "function cleanStatus(s){return String(s==null?'':s).replace(/\\s*\\([^)]*\\)\\s*$/,'').trim();}" +
    "function fmtAgo(ms){if(ms==null||isNaN(ms))return'chưa từng gửi';var s=Math.floor(ms/1000);if(s<60)return s+' giây trước';var m=Math.floor(s/60);var r=s%60;return m+' phút '+r+' giây trước';}" +
    "document.getElementById('clearBtn').addEventListener('click',function(){fetch('/api/clear',{method:'POST'}).then(function(){poll();});});" +
    "function setCardsStale(stale){" +
    "['cardAi','cardDht','cardGps'].forEach(function(id){var el=document.getElementById(id);if(stale)el.classList.add('stale');else el.classList.remove('stale');});" +
    "}" +
    "function poll(){" +
    "fetch('/api/status?t='+Date.now(),{cache:'no-store'})" +
    ".then(function(r){return r.json();})" +
    ".then(function(d){" +
    "var latObj=d.latest||{};var hist=d.history||[];var isA=Boolean(latObj.alert);" +
    "var isOnline=Boolean(d.esp_online);var agoMs=d.elapsed_ms;" +
    "var bn=document.getElementById('banner');var tg=document.getElementById('tag');" +
    "var tb=document.getElementById('topBadge');var dt=document.getElementById('dot');var lt=document.getElementById('liveTxt');" +
    "var on=document.getElementById('offNote');var hb=document.getElementById('hbTxt');" +
    "if(!isOnline){" +
    "tb.className='badge offline';dt.style.background='#f59e0b';lt.textContent='Mất kết nối ESP32-S3';" +
    "bn.className='banner offline';tg.textContent='⚠️ MẤT KẾT NỐI TRẠM 4G (QUÁ 2 PHÚT)';" +
    "document.getElementById('stTxt').textContent='ESP32-S3 không gửi dữ liệu lên máy chủ ('+fmtAgo(agoMs)+')';" +
    "on.style.display='block';" +
    "on.textContent='Dữ liệu cảm biến/GPS bên dưới là lần nhận cuối cùng. Kiểm tra nguồn cấp, SIM A7680C hoặc sóng 4G.';" +
    "hb.textContent='Không có tín hiệu ('+fmtAgo(agoMs)+')';setCardsStale(true);" +
    "}else{" +
    "tb.className='badge';dt.style.background='#10b981';lt.textContent='ESP32-S3 đang kết nối ('+Math.floor((agoMs||0)/1000)+'s)';" +
    "on.style.display='none';hb.textContent='Tín hiệu gần nhất: '+fmtAgo(agoMs);setCardsStale(false);" +
    "if(isA){bn.className='banner alert';tg.textContent='⚠️ PHÁT HIỆN MÁY CƯA';}else{bn.className='banner';tg.textContent='MÔI TRƯỜNG BÌNH THƯỜNG';}" +
    "var curSt=cleanStatus(latObj.status)||'Đang giám sát...';" +
    "document.getElementById('stTxt').textContent=curSt;" +
    "}" +
    "document.getElementById('updTxt').textContent='Gói tin cuối lúc: '+(latObj.updated_at_vi||'Chưa có dữ liệu')+' (Gói #'+Number(latObj.seq||0)+')';" +
    "document.getElementById('devId').textContent=latObj.device||'esp32s3-a7680c';" +
    "var avg=Number(latObj.chainsaw_avg||0);" +
    "document.getElementById('aiVal').textContent=avg.toFixed(1)+'%';" +
    "var fl=document.getElementById('aiBar');fl.style.width=Math.max(0,Math.min(100,avg))+'%';fl.style.background=!isOnline?'#f59e0b':(isA?'#ef4444':'#38bdf8');" +
    "if(latObj.dht_valid){document.getElementById('dhtVal').textContent=Number(latObj.temp).toFixed(1)+' °C / '+Number(latObj.hum).toFixed(1)+' %';document.getElementById('dhtSub').textContent=isOnline?'Cảm biến DHT11 hoạt động bình thường':'Giá trị DHT11 lần cuối trước khi mất kết nối';}" +
    "else{document.getElementById('dhtVal').textContent='-- °C / -- %';document.getElementById('dhtSub').textContent='Chưa có dữ liệu hợp lệ từ DHT11';}" +
    "var mb=document.getElementById('mapBtn');var mf=document.getElementById('mapFrame');var me=document.getElementById('mapEmpty');var mc=document.getElementById('mapCoordTxt');" +
    "if(latObj.gps_valid){" +
    "var la=Number(latObj.lat).toFixed(6);var lo=Number(latObj.lng).toFixed(6);" +
    "var gUrl='https://maps.google.com/?q='+la+','+lo;" +
    "document.getElementById('gpsVal').textContent=la+', '+lo;" +
    "document.getElementById('gpsSub').textContent='Đã khóa vị trí (FIX) • Vệ tinh: '+(latObj.sat||0);" +
    "mb.href=gUrl;mb.style.display='inline-flex';" +
    "mc.textContent='Tọa độ: '+la+', '+lo+' ('+(latObj.sat||0)+' vệ tinh)';" +
    "me.style.display='none';mf.style.display='block';" +
    "var mk=Number(latObj.lat).toFixed(5)+','+Number(latObj.lng).toFixed(5);" +
    "if(mk!==lastMapKey){lastMapKey=mk;mf.src='https://maps.google.com/maps?q='+la+','+lo+'&z=16&output=embed';}" +
    "}else{" +
    "document.getElementById('gpsVal').textContent='Chưa định vị (NOFIX)';" +
    "document.getElementById('gpsSub').textContent='Số vệ tinh: '+(latObj.sat||0);" +
    "mb.style.display='none';mc.textContent='Chưa có tọa độ FIX';" +
    "mf.style.display='none';me.style.display='flex';lastMapKey='';" +
    "}" +
    "document.getElementById('seqVal').textContent='#'+Number(d.alert_count||hist.length||0);" +
    "document.getElementById('seqSub').textContent='Tổng gói 4G đã nhận: #'+Number(latObj.seq||0)+' • Chỉ lưu phát hiện máy cưa';" +
    "var tb=document.getElementById('tbody');" +
    "if(!hist.length){tb.innerHTML=\"<tr><td colspan='6' style='text-align:center;color:#8fa1bf'>Chưa có gói tin phát hiện máy cưa nào được ghi nhận</td></tr>\";}" +
    "else{var rows='';for(var i=0;i<hist.length;i++){var it=hist[i];" +
    "var ds=it.dht_valid?(Number(it.temp).toFixed(1)+'°C / '+Number(it.hum).toFixed(1)+'%'):'--';" +
    "var gs=it.gps_valid?('<a href=\"https://maps.google.com/?q='+Number(it.lat).toFixed(6)+','+Number(it.lng).toFixed(6)+'\" target=\"_blank\" rel=\"noopener\" style=\"color:#38bdf8;text-decoration:underline\">'+Number(it.lat).toFixed(5)+', '+Number(it.lng).toFixed(5)+' 📍</a>'):'NOFIX';" +
    "var rowSt=cleanStatus(it.status)||'PHÁT HIỆN MÁY CƯA';" +
    "rows+='<tr><td>#'+Number(it.seq||0)+'</td><td>'+esc(it.time)+'</td><td class=\"warn\">'+esc(rowSt)+'</td><td>'+Number(it.chainsaw_avg||0).toFixed(1)+'%</td><td>'+esc(ds)+'</td><td>'+gs+'</td></tr>';}" +
    "tb.innerHTML=rows;}" +
    "})" +
    ".catch(function(){var tb=document.getElementById('topBadge');tb.className='badge offline';document.getElementById('dot').style.background='#ef4444';document.getElementById('liveTxt').textContent='Mất kết nối tới máy chủ Web';});" +
    "}" +
    "poll();setInterval(poll,2000);" +
    "</script>" +
    "</body>" +
    "</html>"
  );
});

app.listen(PORT, () => {
  console.log("Server running on port " + PORT);
});
