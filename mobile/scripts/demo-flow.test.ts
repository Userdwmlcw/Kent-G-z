// Çevrimdışı demo sunucusunun uçtan uca senaryo testi: npm run test:demo
import { configureDemo, demoLogin, demoRegister, handle, resetDemo, setAccountPersistence, type StoredAccount } from "../src/lib/demo/server";
configureDemo({ samples: true });
const as = (email: string) => demoLogin(email, "KentGoz!2026");
const op = as("operator@kentgoz.test"), fa = as("saha6.1@kentgoz.test"), ci = as("vatandas1@kentgoz.test"), an = as("analist@kentgoz.test");
const call = (user: any, method: "GET"|"POST", path: string, body: any = {}) => JSON.parse(JSON.stringify(handle({ method, path, body, user }))) as any;
const ok = (c: boolean, m: string) => { if (!c) { console.error("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };

const cats = call(null, "GET", "/public/categories").items;
const pot = cats.find((c: any) => c.code === "ROAD.POTHOLE");
const ice = cats.find((c: any) => c.code === "WEATHER.ICE");
ok(cats.length > 20, `kategoriler ${cats.length}`);

const issues = call(op, "GET", "/issues?resolvedWithinDays=3&limit=400");
ok(issues.items.length > 30, `iş listesi ${issues.items.length}, SLA aşımı ${issues.summary.slaBreached}`);
ok(issues.items.every((i: any) => Date.parse(i.lastReportedAt) <= Date.now() + 1000), "tarihler şimdiye kaydırıldı");

const t = call(ci, "POST", "/triage/analyze", { categoryId: pot.id, text: "Okul önündeki çukur çok derin, dün bir çocuk düştü ACİL", latitude: 39.9076, longitude: 41.2774 });
ok(t.urgency.score >= 7, `triage skor ${t.urgency.score} ${t.urgency.level} sinyaller: ${t.urgency.signals.map((s: any) => s.label).join(", ")}`);
const t2 = call(ci, "POST", "/triage/analyze", { categoryId: pot.id, text: "Sokak lambası yanmıyor her yer karanlık" });
ok(t2.suggestedCategory?.code === "LIGHT.STREETLIGHT", `kategori önerisi ${t2.suggestedCategory?.nameTr}`);

const r1 = call(ci, "POST", "/reports", { categoryId: pot.id, latitude: "39.9076", longitude: "41.2774", description: "Okul önündeki çukur çok derin, dün bir çocuk düştü", citizenUrgency: "3", channel: "PWA", photos: ["file:///a.jpg"] });
ok(r1.outcome === "CREATED" && /^KG-\d\d-[A-Z0-9]{8}$/.test(r1.issue.trackingCode), `yeni kayıt ${r1.issue.trackingCode} ${r1.issue.priority} ${r1.issue.neighbourhood}`);
const r2 = call(ci, "POST", "/reports", { categoryId: pot.id, latitude: "39.90775", longitude: "41.2774", citizenUrgency: "2" });
ok(r2.outcome === "MERGED" && r2.issue.reportCount === 2, `kümeleme: ${r2.merge?.distanceM} m, ${r2.issue.reportCount} bildirim`);
ok(call(ci, "GET", "/reports/mine").items.length >= 17, "vatandaşın bildirimleri güncellendi");
ok(call(null, "GET", `/public/track/${r1.issue.trackingCode.toLowerCase()}`).status === "NEW", "takip kodu sorgusu");
ok(call(op, "GET", "/notifications").items[0].title.includes("bildirim"), "operatöre yeni bildirim düştü");

const sug = call(op, "GET", `/work-orders/${r1.issue.id}/team-suggestions`);
ok(sug.suggestions.length > 0 && sug.suggestions[0].recommended, `ekip önerisi: ${sug.suggestions.map((s: any) => `${s.team.name}(${s.score})`).join(", ")}`);
const detail = call(op, "GET", `/issues/${r1.issue.id}`);
const asg = call(op, "POST", `/work-orders/${r1.issue.id}/assign`, { teamId: sug.suggestions[0].team.id, expectedVersion: detail.version });
ok(asg.issue.status === "ASSIGNED", `atama → ${asg.issue.assignedTeam.name}`);
let conflict = false; try { call(op, "POST", `/work-orders/${r1.issue.id}/assign`, { teamId: sug.suggestions[0].team.id, expectedVersion: detail.version }); } catch (e: any) { conflict = e.status === 409; }
ok(conflict, "eski sürümle atama 409");
let forb = false; try { call(an, "POST", `/work-orders/${r1.issue.id}/assign`, { teamId: "x" }); } catch (e: any) { forb = e.status === 403; } ok(forb, "analist atayamaz (403)");
ok(call(ci, "GET", "/notifications").items[0].title.includes("ekibe"), "vatandaşa 'ekibe iletildi' bildirimi");

const tasks = call(fa, "GET", "/work-orders/mine").items;
ok(tasks.length > 3, `saha görevleri ${tasks.length}`);
const fs = call(fa, "POST", "/field/duty", { dutyStatus: "AVAILABLE" }); ok(fs.teams[0].isInField, "vardiya: sahada");
call(fa, "POST", "/field/location", { latitude: 51.5, longitude: 0 }); ok(call(fa,"GET","/field/me").teams[0].isInField, "kent dışı konum kentte tutuldu");
const task = tasks.find((x: any) => x.status === "ASSIGNED");
const st = call(fa, "POST", `/work-orders/${task.id}/start`, { expectedVersion: task.version });
ok(st.issue.status === "IN_PROGRESS", "işe başla");
let need = ""; try { call(fa, "POST", `/work-orders/${task.id}/resolve`, { resolutionNote: "Kısa", expectedVersion: st.issue.version }); } catch (e: any) { need = e.message; } ok(!!need, `kısa not reddi: ${need}`);
const res = call(fa, "POST", `/work-orders/${task.id}/resolve`, { resolutionNote: "Sorun yerinde giderildi, alan temizlendi.", expectedVersion: st.issue.version, afterPhotos: ["file:///b.jpg"], actions: task.category.winterOps ? "SALTING" : "" });
ok(res.issue.status === "RESOLVED", `iş kapatıldı ${res.issue.trackingCode}`);
ok(!call(fa, "GET", "/work-orders/mine").items.some((x: any) => x.id === task.id), "kapatılan iş listeden düştü");
ok(call(op, "GET", "/issues").items.find((x: any) => x.id === task.id)?.urgency === "RESOLVED", "merkezde çözüldü görünüyor");

const w = call(op, "GET", "/waste/overview"); ok(w.kpis.total === 37, `atık KPI: dolu ${w.kpis.full}, açık görev ${w.kpis.openTasks}`);
const free = call(op, "GET", "/waste/containers").items.find((c: any) => !c.activeIssue && c.state !== "OFFLINE");
const dsp = call(op, "POST", `/waste/containers/${free.id}/dispatch`); ok(!!dsp.assignment, `konteyner ${free.code} → ${dsp.assignment?.issue.assignedTeam?.name}`);

const dets = call(op, "GET", "/drones/detections?status=PENDING_REVIEW").items; ok(dets.length > 0, `bekleyen tespit ${dets.length}`);
const d0 = dets[0]; const cat = cats.find((c: any) => c.code === d0.categoryCode);
const rank = call(op, "GET", `/dispatch/rank?categoryId=${cat.id}&latitude=${d0.latitude}&longitude=${d0.longitude}`).suggestions;
const conf = call(op, "POST", `/drones/detections/${d0.id}/confirm`, { assignTeamId: rank[0].team.id });
ok(conf.status === "CONFIRMED" && conf.issue?.assignedTeam, `drone onayı → ${conf.issue.trackingCode} · ${conf.issue.assignedTeam?.name}`);
ok(call(op, "POST", `/drones/detections/${dets[1].id}/dismiss`).status === "DISMISSED", "yanlış alarm");
ok(call(op, "GET", "/drones").items.length === 3, "drone filosu");
let bad = false; try { demoLogin("operator@kentgoz.test", "yanlis"); } catch (e: any) { bad = e.status === 401; } ok(bad, "yanlış şifre 401");

// ── Birim bazlı saha ekranları: su arızası ESKİ ekibine gider ──
import { FIELD_ACCOUNTS } from "../src/lib/demo-accounts";
for (const f of FIELD_ACCOUNTS) {
  const u = as(f.email);
  const me = call(u, "GET", "/field/me").teams[0];
  ok(u.role === "FIELD_AGENT" && me?.name === f.team, `${f.email} → ${me?.name} (${call(u, "GET", "/work-orders/mine").items.length} görev)`);
}
const su = as("saha5.1@kentgoz.test");
const suTasks = call(su, "GET", "/work-orders/mine").items;
ok(suTasks.length >= 2 && suTasks.every((t: any) => t.category.group === "INFRASTRUCTURE"), `Su Arıza Ekibi görevleri: ${suTasks.map((t: any) => t.category.nameTr).join(", ")}`);
ok(!call(fa, "GET", "/work-orders/mine").items.some((t: any) => t.category.group === "INFRASTRUCTURE"), "temizlik ekibine su işi düşmüyor");
const manhole = call(op, "GET", "/issues").items.find((i: any) => i.category.code === "INFRA.MANHOLE" && i.status === "NEW");
ok(!!manhole, `atanmamış rögar ihbarı merkezde: ${manhole?.trackingCode}`);
const msug = call(op, "GET", `/work-orders/${manhole.id}/team-suggestions`).suggestions;
ok(msug.every((s: any) => s.team.department.name.startsWith("ESKİ")), `öneriler yalnızca ESKİ: ${msug.map((s: any) => s.team.name).join(", ")}`);
const best = msug[0].team;
call(op, "POST", `/work-orders/${manhole.id}/assign`, { teamId: best.id, expectedVersion: manhole.version });
const agent = as(FIELD_ACCOUNTS.find((f) => f.team === best.name)!.email);
ok(call(agent, "GET", "/work-orders/mine").items.some((t: any) => t.id === manhole.id), `rögar işi ${best.name} saha ekranına düştü`);
const leak = cats.find((c: any) => c.code === "INFRA.WATER_LEAK");
const wr = call(ci, "POST", "/reports", { categoryId: leak.id, latitude: "39.8990", longitude: "41.2600", description: "Su borusu patladı", citizenUrgency: "3" });
const wsug = call(op, "GET", `/work-orders/${wr.issue.id}/team-suggestions`).suggestions;
ok(wsug[0].recommended && wsug[0].team.department.name.startsWith("ESKİ"), `vatandaşın su ihbarı → önerilen: ${wsug[0].team.name}`);

// ── Temiz başlangıç (uygulamanın varsayılanı): hazır kayıt yok, akış sıfırdan ──
configureDemo({ samples: false });
resetDemo();
{
  const op2 = as("operator@kentgoz.test"), ci2 = as("vatandas1@kentgoz.test"), su2 = as("saha5.1@kentgoz.test");
  ok(call(op2, "GET", "/issues").items.length === 0, "temiz başlangıç: merkezde hazır iş yok");
  ok(call(ci2, "GET", "/reports/mine").items.length === 0, "temiz başlangıç: vatandaşın hazır bildirimi yok");
  ok(call(ci2, "GET", "/notifications").items.length === 0 && call(op2, "GET", "/notifications").items.length === 0, "temiz başlangıç: bildirim mesajı yok");
  ok(FIELD_ACCOUNTS.every((f) => call(as(f.email), "GET", "/work-orders/mine").items.length === 0), "temiz başlangıç: saha ekiplerinin listesi boş");
  ok(call(op2, "GET", "/waste/containers").items.every((c: any) => !c.activeIssue), "temiz başlangıç: açık toplama görevi yok");
  const cats2 = call(null, "GET", "/public/categories").items;
  const leak2 = cats2.find((c: any) => c.code === "INFRA.WATER_LEAK");
  const r = call(ci2, "POST", "/reports", { categoryId: leak2.id, latitude: "39.9040", longitude: "41.2700", description: "Su borusu patladı, yola su fışkırıyor", citizenUrgency: "3" });
  ok(call(op2, "GET", "/issues").items.length === 1, `vatandaş bildirdi → merkezde 1 iş (${r.issue.trackingCode})`);
  const sug2 = call(op2, "GET", `/work-orders/${r.issue.id}/team-suggestions`).suggestions;
  const v = call(op2, "GET", `/issues/${r.issue.id}`).version;
  call(op2, "POST", `/work-orders/${r.issue.id}/assign`, { teamId: sug2[0].team.id, expectedVersion: v });
  const agent2 = as(FIELD_ACCOUNTS.find((f) => f.team === sug2[0].team.name)!.email);
  const task2 = call(agent2, "GET", "/work-orders/mine").items[0];
  ok(task2?.id === r.issue.id, `${sug2[0].team.name} listesinde tek iş: ${task2?.trackingCode}`);
  const st2 = call(agent2, "POST", `/work-orders/${task2.id}/start`, { expectedVersion: task2.version });
  call(agent2, "POST", `/work-orders/${task2.id}/resolve`, { resolutionNote: "Boru değiştirildi, su verildi.", expectedVersion: st2.issue.version, afterPhotos: ["file:///x.jpg"] });
  ok(call(ci2, "GET", "/notifications").items.some((n: any) => n.title.includes("çözüldü")), "vatandaşa 'çözüldü' bildirimi geldi");
  ok(call(null, "GET", `/public/track/${r.issue.trackingCode}`).status === "RESOLVED", "takip kodu: Çözüldü");
}

// ── Kayıt → çıkış → uygulama yeniden açılır → aynı hesapla giriş ──
{
  let disk: string = "[]"; // telefonun güvenli deposu yerine
  const store = { load: () => JSON.parse(disk) as StoredAccount[], save: (l: StoredAccount[]) => { disk = JSON.stringify(l); } };
  setAccountPersistence(store);
  const email = "Yeni.Kullanici@Ornek.com", pass = "Sifre12345a";
  const u = demoRegister({ fullName: "Yeni Kullanıcı", email, password: pass });
  ok(u.role === "CITIZEN", "kayıt oldu");
  ok(!disk.includes(pass) && disk.includes("passwordHash"), "depoda şifre düz metin değil (yalnızca özet)");
  setAccountPersistence(store); // uygulama kapatılıp açıldı: bellek sıfır, depo duruyor
  ok(demoLogin(email, pass).email === email.toLowerCase(), "yeniden açılıştan sonra aynı hesapla giriş");
  ok(demoLogin("  yeni.kullanici@ornek.com ", pass).id === u.id, "e-posta büyük/küçük harf ve boşluktan etkilenmiyor");
  let wrong = false; try { demoLogin(email, "Sifre12345b"); } catch (e: any) { wrong = e.status === 401; } ok(wrong, "yanlış şifre reddedildi");
  let dup = false; try { demoRegister({ fullName: "Başka Biri", email, password: pass }); } catch (e: any) { dup = e.status === 409; } ok(dup, "aynı e-postayla ikinci kayıt engellendi (yeniden açılıştan sonra da)");
  resetDemo();
  ok(demoLogin(email, pass).id === u.id, "“Demoyu temiz başlat” sonrası hesap duruyor");
  const r = call(demoLogin(email, pass), "POST", "/reports", { categoryId: cats.find((c: any) => c.code === "ROAD.POTHOLE").id, latitude: "39.91", longitude: "41.26", citizenUrgency: "2" });
  ok(call(demoLogin(email, pass), "GET", "/reports/mine").items[0]?.issue.trackingCode === r.issue.trackingCode, "yeni hesapla bildirim yapılabiliyor");
  setAccountPersistence(null);
}
