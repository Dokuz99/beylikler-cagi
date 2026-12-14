// BEYLİKLER ÇAĞI - Admin paneli
// Yönetici işlemleri: oyun ayarları, oyuncu düzenleme, duyuru,
// beylik hazinesi ve seçim yönetimi. Her işlem admin_log'a yazılır.
const inv = require('./inventory');
const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

// Yalnızca admin olan oyuncular bu modüle erişir
async function adminMi(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT admin FROM players WHERE id=$1`, [playerId]);
  return !!(p && p.admin);
}

async function kontrol(c, playerId) {
  if (!(await adminMi(c, playerId)))
    throw new Error('Bu bölüm yalnızca yöneticilere açık');
}

async function kaydet(c, playerId, islem, ayrinti) {
  await c.query(
    `INSERT INTO admin_log (player_id, islem, ayrinti) VALUES ($1,$2,$3)`,
    [playerId, islem, ayrinti ? JSON.stringify(ayrinti) : null]);
}

// Panelin açılış verisi
async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    await kontrol(c, playerId);

    const { rows: [p] } = await c.query(
      `SELECT admin FROM players WHERE id=$1`, [playerId]);
    const { rows: ayarlar } = await c.query(
      `SELECT key, value, note FROM game_config ORDER BY key`);
    const { rows: oyuncular } = await c.query(
      `SELECT p.id, p.username, p.beylik_id, b.ad AS beylik, p.akce,
              p.guc, p.zeka, p.karizma, p.karin, p.meslek, p.admin,
              p.busy_reason, p.busy_until
         FROM players p JOIN beyliks b ON b.id = p.beylik_id
        ORDER BY p.id`);
    const { rows: beylikler } = await c.query(
      `SELECT id, ad, hazine, sayginlik, vergi_oran, kutluk, hastalik, savas
         FROM beyliks ORDER BY id`);
    const { rows: secimler } = await c.query(
      `SELECT s.id, s.beylik_id, b.ad AS beylik, s.donem, s.durum, s.bitis,
              (SELECT COUNT(*) FROM secim_gruplari g WHERE g.secim_id=s.id) AS grup,
              (SELECT COUNT(*) FROM secim_oylari o WHERE o.secim_id=s.id) AS oy
         FROM secimler s JOIN beyliks b ON b.id=s.beylik_id
        ORDER BY s.id DESC LIMIT 20`)
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });
    const { rows: log } = await c.query(
      `SELECT a.islem, a.ayrinti, a.at, pl.username
         FROM admin_log a LEFT JOIN players pl ON pl.id=a.player_id
        ORDER BY a.at DESC LIMIT 30`);

    return { admin: p.admin, ayarlar, oyuncular, beylikler, secimler, log };
  } finally { c.release(); }
}

// Oyun ayarı değiştir
async function ayarKur(pool, playerId, key, deger) {
  key = String(key || '').trim();
  if (!key) throw new Error('Ayar adı gerekli');
  return tx(pool, async c => {
    await kontrol(c, playerId);
    // Değeri JSON olarak sakla; sayı/boolean/metin olabilir
    let ham = String(deger);
    if (ham === 'true' || ham === 'false') ham = ham;
    else if (/^-?\d+(\.\d+)?$/.test(ham)) ham = Number(ham);
    await c.query(
      `INSERT INTO game_config (key, value) VALUES ($1,$2::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, JSON.stringify(ham)]);
    await kaydet(c, playerId, 'ayar', { key, deger: ham });
    return { key, deger: ham };
  });
}

// Oyuncu alanlarını düzenle
async function oyuncuDuzenle(pool, playerId, hedefId, alanlar) {
  alanlar = alanlar || {};
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const izinli = ['akce', 'guc', 'zeka', 'karizma', 'karin', 'meslek', 'beylik_id', 'admin'];
    const setler = [], degerler = [];
    for (const [k, v] of Object.entries(alanlar)) {
      if (!izinli.includes(k)) continue;
      setler.push(`${k} = $${setler.length + 1}`);
      degerler.push(k === 'admin' ? (v === true || v === 'true')
        : k === 'meslek' ? String(v).slice(0, 30) : Number(v));
    }
    if (!setler.length) throw new Error('Değiştirilecek alan yok');
    degerler.push(Number(hedefId));
    const { rowCount } = await c.query(
      `UPDATE players SET ${setler.join(', ')} WHERE id = $${degerler.length}`, degerler);
    if (!rowCount) throw new Error('Oyuncu bulunamadı');
    await kaydet(c, playerId, 'oyuncu', { hedef: Number(hedefId), alanlar });
    return { hedef: Number(hedefId), alanlar };
  });
}

// Beylik hazinesi / saygınlığı / vergisi
async function beylikDuzenle(pool, playerId, beylikId, alanlar) {
  alanlar = alanlar || {};
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const izinli = ['hazine', 'sayginlik', 'vergi_oran', 'kutluk', 'hastalik', 'savas'];
    const setler = [], degerler = [];
    for (const [k, v] of Object.entries(alanlar)) {
      if (!izinli.includes(k)) continue;
      setler.push(`${k} = $${setler.length + 1}`);
      degerler.push(['kutluk', 'hastalik', 'savas'].includes(k)
        ? (v === true || v === 'true') : Number(v));
    }
    if (!setler.length) throw new Error('Değiştirilecek alan yok');
    degerler.push(Number(beylikId));
    const { rowCount } = await c.query(
      `UPDATE beyliks SET ${setler.join(', ')} WHERE id = $${degerler.length}`, degerler);
    if (!rowCount) throw new Error('Beylik bulunamadı');
    await kaydet(c, playerId, 'beylik', { beylik: Number(beylikId), alanlar });
    return { beylik: Number(beylikId), alanlar };
  });
}

// Duyuru gönder: herkese ya da tek beyliğe
async function duyuru(pool, playerId, { baslik, mesaj, beylikId }) {
  baslik = String(baslik || '').trim().slice(0, 80);
  mesaj = String(mesaj || '').trim().slice(0, 500);
  if (!baslik) throw new Error('Duyuru başlığı gerekli');
  return tx(pool, async c => {
    await kontrol(c, playerId);
    await bildirim.ekle(c, { beylikId: beylikId ? Number(beylikId) : null,
      tur: 'admin', baslik, mesaj });
    await kaydet(c, playerId, 'duyuru', { baslik, beylikId: beylikId || null });
    return { baslik, mesaj, beylikId: beylikId || null };
  });
}

// Seçim yönetimi: iptal et, süresini uzat
async function secimIslem(pool, playerId, secimId, islem) {
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const { rows: [s] } = await c.query(
      `SELECT * FROM secimler WHERE id=$1`, [secimId]);
    if (!s) throw new Error('Seçim bulunamadı');
    if (islem === 'iptal') {
      await c.query(`UPDATE secimler SET durum='iptal' WHERE id=$1`, [secimId]);
    } else if (islem === 'oylama') {
      await c.query(
        `UPDATE secimler SET durum='oylama', bitis = now() + interval '1 day'
          WHERE id=$1`, [secimId]);
    } else if (islem === 'uzat') {
      await c.query(
        `UPDATE secimler SET bitis = bitis + interval '24 hours' WHERE id=$1`, [secimId]);
    } else {
      throw new Error('Geçersiz seçim işlemi');
    }
    await kaydet(c, playerId, 'secim', { secim: Number(secimId), islem });
    return { secim: Number(secimId), islem };
  });
}

// Gün sonunu elle çalıştır (test için)
async function gunSonu(pool, playerId) {
  return tx(pool, async c => {
    await kontrol(c, playerId);
    await kaydet(c, playerId, 'gunsonu', {});
    return { tetiklendi: true };
  });
}

module.exports = { durum, ayarKur, oyuncuDuzenle, beylikDuzenle, duyuru,
  secimIslem, gunSonu, adminMi };
