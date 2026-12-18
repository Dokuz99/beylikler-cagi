// BEYLİKLER ÇAĞI - Admin paneli
// Yönetici işlemleri: oyun ayarları, oyuncu düzenleme, duyuru,
const karakter = require('./karakter');
const beylik = require('./beylik');
const otomatik = require('./otomatik');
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
    // Hediye adedi ayari yoksa ekle (panelde gorunur)
    await c.query(
      `INSERT INTO game_config (key, value, note) VALUES
         ('admin_hediye_adet', '10', 'Yoneticiye verilecek urun adedi (her urunden)')
       ON CONFLICT (key) DO NOTHING`).catch(() => {});
    const { rows: ayarlar } = await c.query(
      `SELECT key, value, note FROM game_config ORDER BY key`);
    const { rows: oyuncular } = await c.query(
      `SELECT p.id, p.username, p.beylik_id, b.ad AS beylik, p.akce,
              p.guc, p.zeka, p.karizma, p.karin, p.meslek, p.admin,
              p.busy_reason, p.busy_until,
              (SELECT o.gorev FROM offices o
                WHERE o.beylik_id = p.beylik_id AND o.player_id = p.id AND o.aktif = TRUE
                ORDER BY o.id DESC LIMIT 1) AS gorev
         FROM players p JOIN beyliks b ON b.id = p.beylik_id
        ORDER BY p.id`)
      .catch(e => e.code === '42P01' ? { rows: [] }
        : (console.error('UYARI admin/oyuncular:', e.message), { rows: [] }));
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

    // Meslek şartları: game_config içindeki meslek_* anahtarları
    const meslekAyarlar = ayarlar.filter(a => String(a.key).startsWith('meslek_'));

    // Doğa ayarları: balık ve maden rezervi (admin panelinden düzenlenir)
    const dogaAyarlar = ayarlar.filter(a =>
      String(a.key).startsWith('balik_') || String(a.key).startsWith('maden_')
      || String(a.key).startsWith('odun_'));

    // Hayvan verim ayarları: gün çarpanları ve tür başına verim.
    // Admin bunları panelden değiştirir; oyun anında yeni değeri okur.
    const hayvanAyarlar = ayarlar.filter(a => {
      const k = String(a.key);
      return k.startsWith('hayvan_gun_')
        || k.endsWith('_olgun_gun')
        || k.endsWith('_miktar')
        || k.endsWith('_kesim_et') || k.endsWith('_kesim_deri')
        || k === 'yun_1gun' || k === 'yun_2gun' || k === 'odun_yan_urun_oran'
        || k === 'tavuk_but_kg';
    });

    // Üretim tarifleri: malzeme, süre ve gereksinimler
    const { rows: tarifler } = await c.query(
      `SELECT t.id, t.meslek, t.urun_id, i.ad AS urun_ad, i.simge,
              t.malzeme, t.sure_gun, t.gerek_guc, t.gerek_zeka
         FROM uretim_tarifleri t LEFT JOIN items i ON i.id = t.urun_id
        ORDER BY t.meslek, i.ad`);

    // Savaş eşyalarının saldırı/savunma katkısı
    const { rows: silahlar } = await c.query(
      `SELECT s.item_id, i.ad, i.simge, s.saldiri, s.savunma, s.tur, s.aciklama
         FROM savas_silahlari s LEFT JOIN items i ON i.id = s.item_id
        ORDER BY s.tur, i.ad`)
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });

    // Divan gorevleri: kim hangi gorevi tutuyor.
    // o.kaynak sutunu eski kurulumlarda yok; o yuzden okunmuyor.
    // Sutun eklendiginde asagidaki satir geri konabilir.
    const { rows: divan } = await c.query(
      `SELECT o.id, o.beylik_id, o.player_id, o.gorev,
              pl.username, b.ad AS beylik_ad
         FROM offices o
         JOIN players pl ON pl.id = o.player_id
         JOIN beyliks b ON b.id = o.beylik_id
        WHERE o.aktif = TRUE ORDER BY o.beylik_id, o.gorev`)
      .catch(e => (console.error('UYARI admin/divan:', e.message), { rows: [] }));

    // Ürün kataloğu: yeni tarif eklerken seçilebilsin
    const { rows: urunler } = await c.query(
      `SELECT id, ad, simge, kategori FROM items ORDER BY kategori, ad`);
    // Oyuncu envanterleri (panelde gosterilir)
    const { rows: envanterSayi } = await c.query(
      `SELECT p.id, p.username, COUNT(i.item_id) AS cesit,
              COALESCE(SUM(i.qty),0) AS toplam
         FROM players p LEFT JOIN inventory i ON i.player_id = p.id
        GROUP BY p.id, p.username ORDER BY p.username`)
      .catch(() => ({ rows: [] }));

    // Gün çarpanı özeti: panelde tek bakışta görünsün
    const gunCarpan = {};
    for (const a of hayvanAyarlar) {
      const m = String(a.key).match(/^hayvan_gun_(\d)$/);
      if (m) gunCarpan[m[1]] = Number(duz(a.value)) || 1;
    }

    return { admin: p.admin, ayarlar, oyuncular, beylikler, secimler, log,
      meslekAyarlar, dogaAyarlar, hayvanAyarlar, gunCarpan,
      tarifler, urunler, silahlar, divan,
      envanterSayi, katalogSayi: urunler.length };
  } finally { c.release(); }
}


// Üretim tarifi ekle ya da güncelle: malzeme, süre, gereksinimler
async function tarifKaydet(pool, playerId, { meslek, urunId, malzeme, sureGun, gerekGuc, gerekZeka }) {
  meslek = String(meslek || '').trim();
  urunId = String(urunId || '').trim();
  if (!meslek || !urunId) throw new Error('Meslek ve ürün seçilmeli');
  const sure = Number(sureGun || 1);
  if (!Number.isInteger(sure) || sure < 1 || sure > 30)
    throw new Error('Süre 1-30 iş günü arasında olmalı');

  // Malzeme: {"demir": 2, "odun": 1} biçiminde
  let mal = malzeme;
  if (typeof mal === 'string') {
    try { mal = JSON.parse(mal); }
    catch { throw new Error('Malzeme JSON biçiminde olmalı: {"demir": 2}'); }
  }
  if (!mal || typeof mal !== 'object' || Array.isArray(mal) || !Object.keys(mal).length)
    throw new Error('En az bir malzeme gerekli');
  for (const [k, v] of Object.entries(mal)) {
    if (!Number.isFinite(Number(v)) || Number(v) < 1)
      throw new Error(`${k} miktarı 1 ya da daha fazla olmalı`);
  }

  return tx(pool, async c => {
    await kontrol(c, playerId);
    const { rows: [it] } = await c.query(`SELECT id FROM items WHERE id=$1`, [urunId]);
    if (!it) throw new Error('Ürün bulunamadı: ' + urunId);
    await c.query(
      `INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka)
       VALUES ($1,$2,$3::jsonb,$4,$5,$6)
       ON CONFLICT (meslek, urun_id) DO UPDATE
         SET malzeme = EXCLUDED.malzeme, sure_gun = EXCLUDED.sure_gun,
             gerek_guc = EXCLUDED.gerek_guc, gerek_zeka = EXCLUDED.gerek_zeka`,
      [meslek, urunId, JSON.stringify(mal), sure,
       Number(gerekGuc || 0), Number(gerekZeka || 0)]);
    await kaydet(c, playerId, 'tarif', { meslek, urunId, malzeme: mal, sure });
    return { meslek, urunId, malzeme: mal, sure };
  });
}

// Üretim tarifini sil
async function tarifSil(pool, playerId, tarifId) {
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const { rowCount } = await c.query(`DELETE FROM uretim_tarifleri WHERE id=$1`, [Number(tarifId)]);
    if (!rowCount) throw new Error('Tarif bulunamadı');
    await kaydet(c, playerId, 'tarif-sil', { tarif: Number(tarifId) });
    return { silindi: Number(tarifId) };
  });
}


// Savaş eşyasının saldırı ve savunma katkısını kaydet
async function silahKaydet(pool, playerId, { itemId, saldiri, savunma, tur, aciklama }) {
  itemId = String(itemId || '').trim();
  if (!itemId) throw new Error('Eşya seçilmeli');
  const s1 = Number(saldiri || 0), s2 = Number(savunma || 0);
  if (!Number.isInteger(s1) || s1 < 0 || s1 > 500)
    throw new Error('Saldırı 0-500 arasında olmalı');
  if (!Number.isInteger(s2) || s2 < 0 || s2 > 500)
    throw new Error('Savunma 0-500 arasında olmalı');
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const { rows: [it] } = await c.query(`SELECT id FROM items WHERE id=$1`, [itemId]);
    if (!it) throw new Error('Eşya bulunamadı: ' + itemId);
    await c.query(
      `INSERT INTO savas_silahlari (item_id, saldiri, savunma, tur, aciklama, guncellendi)
       VALUES ($1,$2,$3,$4,$5,now())
       ON CONFLICT (item_id) DO UPDATE
         SET saldiri = EXCLUDED.saldiri, savunma = EXCLUDED.savunma,
             tur = EXCLUDED.tur, aciklama = EXCLUDED.aciklama,
             guncellendi = now()`,
      [itemId, s1, s2, String(tur || 'diger').slice(0, 20), String(aciklama || '').slice(0, 120)]);
    await kaydet(c, playerId, 'silah', { itemId, saldiri: s1, savunma: s2 });
    return { itemId, saldiri: s1, savunma: s2 };
  });
}

// Yeni savaş eşyası tanımı (katalogda olan bir ürün için)
async function silahEkle(pool, playerId, itemId) {
  return silahKaydet(pool, playerId, { itemId, saldiri: 0, savunma: 0, tur: 'diger' });
}


// Admin görev ataması: istediği oyuncuya istediği görevi verir.
// Her görev tek kişiye verilir; o görev başkasındaysa önce kapatılır.
async function gorevVer(pool, playerId, hedefId, gorev) {
  gorev = String(gorev || '').trim();
  const izinli = ['bey', 'kadi', 'beylerbeyi', 'defterdar'];
  if (!izinli.includes(gorev)) throw new Error('Geçersiz görev');
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const { rows: [hedef] } = await c.query(
      `SELECT id, username, beylik_id FROM players WHERE id=$1`, [Number(hedefId)]);
    if (!hedef) throw new Error('Oyuncu bulunamadı');

    // Aynı görev beylikte başkasındaysa kapatılır (tek görev, tek kişi)
    await c.query(
      `UPDATE offices SET aktif=FALSE WHERE beylik_id=$1 AND gorev=$2`,
      [hedef.beylik_id, gorev]);

    // veren_id ve kaynak sutunlari eski kurulumlarda yok; yalnizca
    // mevcut sutunlar yazilir (schema_v59 bunlari ekler).
    await c.query(
      `INSERT INTO offices (beylik_id, player_id, gorev, aktif)
       VALUES ($1,$2,$3,TRUE)`,
      [hedef.beylik_id, hedef.id, gorev]);

    // Bey görevi tahtı da getirir
    if (gorev === 'bey') {
      await c.query(
        `INSERT INTO taht (beylik_id, player_id) VALUES ($1,$2)
         ON CONFLICT (beylik_id) DO UPDATE SET player_id=EXCLUDED.player_id, oturdu=now()`,
        [hedef.beylik_id, hedef.id]);
    }

    await kaydet(c, playerId, 'gorev', { hedef: hedef.id, gorev });
    await bildirim.ekle(c, { playerId: hedef.id, tur: 'islem',
      baslik: 'Görev verildi', mesaj: `Yönetici sana ${gorev} görevini verdi` });
    return { hedef: hedef.username, gorev };
  });
}

// Oyun ayarı değiştir
// Hediye: URUN ve ADET admin tarafından seçilir.
// hedefId verilmezse admin kendine alır; urunId verilmezse tüm katalog.
async function hediyeVer(pool, playerId, hedefId, urunId, adet) {
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const hedef = Number(hedefId) || Number(playerId);
    const n = Math.max(1, Math.min(9999, sayi(adet) || 1));
    const tek = urunId ? String(urunId) : null;

    const { rows: [h] } = await c.query(
      `SELECT username FROM players WHERE id=$1`, [hedef]);
    if (!h) throw new Error('Hedef oyuncu bulunamadı');

    // Ürün listesi: tek ürün seçildiyse yalnızca o, yoksa tüm katalog
    const { rows: urunler } = tek
      ? await c.query(`SELECT id, ad FROM items WHERE id=$1`, [tek])
      : await c.query(`SELECT id, ad FROM items ORDER BY kategori, ad`);
    if (!urunler.length) throw new Error('Ürün bulunamadı: ' + (tek || 'katalog boş'));

    let verilen = 0, toplamAdet = 0, atlanan = [];
    for (const u of urunler) {
      try {
        await c.query(
          `INSERT INTO inventory (player_id, item_id, qty) VALUES ($1,$2,$3)
           ON CONFLICT (player_id, item_id)
           DO UPDATE SET qty = inventory.qty + EXCLUDED.qty`,
          [hedef, u.id, n]);
        verilen++; toplamAdet += n;
      } catch (e) { atlanan.push(u.id); }
    }

    await kaydet(c, playerId, 'hediye', { hedef, urun: tek, adet: n, verilen, atlanan });
    await bildirim.ekle(c, { playerId: hedef, tur: 'islem',
      baslik: 'Yönetici hediyesi',
      mesaj: tek
        ? `Yönetici sana ${n} adet ${urunler[0].ad} gönderdi`
        : `Yönetici katalogdaki ${verilen} üründen ${n} adet gönderdi` });

    return { adet: n, verilen, toplamAdet, toplam: urunler.length,
      atlanan, oyuncu: h.username, urun: tek ? urunler[0].ad : null };
  });
}

// Oyuncunun envanterinden her seyi temizle (yönetici testi icin)
async function envanterSifirla(pool, playerId, hedefId) {
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const { rowCount } = await c.query(
      `DELETE FROM inventory WHERE player_id=$1`, [Number(hedefId)]);
    await kaydet(c, playerId, 'envanter_sifirla', { hedef: Number(hedefId), silinen: rowCount });
    return { silinen: rowCount || 0 };
  });
}

// Maden rezervleri: her beylik ve her maden icin ayri ayri.
async function madenListe(pool, playerId) {
  const c = await pool.connect();
  try {
    await kontrol(c, playerId);
    // Maden, orman ve balik: her kaynagin rezervi ayri ayri yonetilir
    const { rows } = await c.query(
      `SELECT k.id, k.beylik_id, b.ad AS beylik, k.urun_id, i.ad AS urun,
              i.simge, k.rezerv, k.rezerv_max, k.verim, k.tip
         FROM kaynaklar k
         JOIN beyliks b ON b.id = k.beylik_id
         JOIN items i ON i.id = k.urun_id
        WHERE k.tip IN ('maden','orman','balik')
        ORDER BY k.tip, b.ad, i.ad`);
    return { madenler: rows };
  } finally { c.release(); }
}

// Kaynak ust siniri SABITTIR: 2000. Degistirilemez.
const REZERV_UST_SINIR = 2000;

// Tek bir kaynaga rezerv yaz. Rezervi YALNIZCA admin degistirir.
// Bos ya da "dolu" deger: ust sinirin tamamina cikar.
async function madenRezerv(pool, playerId, kaynakId, deger) {
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const { rows: [k] } = await c.query(
      `SELECT id, rezerv, rezerv_max FROM kaynaklar WHERE id=$1 FOR UPDATE`,
      [Number(kaynakId)]);
    if (!k) throw new Error('Kaynak bulunamadı');

    // Ust sinir her zaman 2000: eski kayitlar da duzeltilir
    const max = REZERV_UST_SINIR;
    if (Number(k.rezerv_max) !== max) {
      await c.query(`UPDATE kaynaklar SET rezerv_max=$1 WHERE id=$2`, [max, k.id]);
    }

    let yeni = max;
    if (deger !== undefined && deger !== null && String(deger).trim() !== ''
        && String(deger).trim().toLowerCase() !== 'dolu') {
      yeni = Number(deger);
      if (!Number.isFinite(yeni) || yeni < 0)
        throw new Error('Rezerv 0 ya da daha büyük olmalı');
      if (yeni > max)
        throw new Error(`Rezerv en fazla ${max} olabilir`);
    }
    await c.query(
      `UPDATE kaynaklar SET rezerv=$1, tukendi=($1 <= 0) WHERE id=$2`,
      [Math.min(yeni, max), k.id]);

    await kaydet(c, playerId, 'kaynak_rezerv', { kaynak: k.id, rezerv: yeni });
    return { kaynak: k.id, rezerv: Math.min(yeni, max), rezerv_max: max };
  });
}

// Butun madenleri doldur
async function madenDoldur(pool, playerId) {
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const { rowCount } = await c.query(
      `UPDATE kaynaklar SET rezerv = rezerv_max, tukendi = FALSE
        WHERE tip IN ('maden','orman','balik')`);
    await kaydet(c, playerId, 'maden_doldur', { adet: rowCount });
    return { doldurulan: rowCount || 0 };
  });
}

// Urun fiyat sinirlari: katalogdaki her urun icin ayri ayri
async function fiyatListe(pool, playerId) {
  const c = await pool.connect();
  try {
    await kontrol(c, playerId);
    const { rows } = await c.query(
      `SELECT f.item_id, i.ad, i.simge, i.kategori, i.agirlik,
              f.min_fiyat, f.max_fiyat
         FROM urun_fiyat f JOIN items i ON i.id = f.item_id
        ORDER BY i.kategori, i.ad`);
    return { fiyatlar: rows };
  } finally { c.release(); }
}

// Tek urunun fiyat sinirini yaz
async function fiyatKaydet(pool, playerId, itemId, minFiyat, maxFiyat) {
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const mn = Number(minFiyat), mx = Number(maxFiyat);
    if (!Number.isInteger(mn) || mn < 1) throw new Error('En alt fiyat en az 1 olmalı');
    if (!Number.isInteger(mx) || mx < mn) throw new Error('En üst fiyat alttan küçük olamaz');
    const { rows: [it] } = await c.query(`SELECT ad FROM items WHERE id=$1`, [String(itemId)]);
    if (!it) throw new Error('Ürün bulunamadı');
    await c.query(
      `INSERT INTO urun_fiyat (item_id, min_fiyat, max_fiyat, guncellendi)
       VALUES ($1,$2,$3,now())
       ON CONFLICT (item_id) DO UPDATE
         SET min_fiyat=EXCLUDED.min_fiyat, max_fiyat=EXCLUDED.max_fiyat,
             guncellendi=now()`, [String(itemId), mn, mx]);
    await kaydet(c, playerId, 'urun_fiyat', { item: itemId, min: mn, max: mx });
    return { itemId, min: mn, max: mx, ad: it.ad };
  });
}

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

    // Görev alanı verilmişse divan kaydı da güncellenir (tek görev, tek kişi)
    const gorev = alanlar.gorev;
    if (gorev !== undefined) {
      const gecerli = ['', 'bey', 'kadi', 'beylerbeyi', 'defterdar'];
      if (!gecerli.includes(String(gorev)))
        throw new Error('Geçersiz görev');
      const { rows: [h] } = await c.query(
        `SELECT beylik_id FROM players WHERE id=$1`, [Number(hedefId)]);
      // Oyuncunun eski görevleri kapatılır
      await c.query(
        `UPDATE offices SET aktif=FALSE WHERE beylik_id=$1 AND player_id=$2`,
        [h.beylik_id, Number(hedefId)]);
      if (String(gorev)) {
        // Aynı görev başkasındaysa o da kapatılır
        await c.query(
          `UPDATE offices SET aktif=FALSE WHERE beylik_id=$1 AND gorev=$2`,
          [h.beylik_id, String(gorev)]);
        await c.query(
          `INSERT INTO offices (beylik_id, player_id, gorev, aktif)
           VALUES ($1,$2,$3,TRUE)`,
          [h.beylik_id, Number(hedefId), String(gorev)]);
        if (String(gorev) === 'bey') {
          await c.query(
            `INSERT INTO taht (beylik_id, player_id) VALUES ($1,$2)
             ON CONFLICT (beylik_id) DO UPDATE SET player_id=EXCLUDED.player_id, oturdu=now()`,
            [h.beylik_id, Number(hedefId)]);
        }
      }
    }

    await kaydet(c, playerId, 'oyuncu', { hedef: Number(hedefId), alanlar });
    return { hedef: Number(hedefId), alanlar };
  });
}

// Beylik hazinesi / saygınlığı / vergisi
async function beylikDuzenle(pool, playerId, beylikId, alanlar) {
  alanlar = alanlar || {};
  return tx(pool, async c => {
    await kontrol(c, playerId);
    const izinli = ['hazine', 'sayginlik', 'vergi_oran', 'sur', 'kutluk', 'hastalik', 'savas'];
    const setler = [], degerler = [];
    for (const [k, v] of Object.entries(alanlar)) {
      if (!izinli.includes(k)) continue;
      setler.push(`${k} = $${setler.length + 1}`);
      if (k === 'sur') {
        // 'var' -> ayardaki savunma degeri, aksi halde 0
        if (v === 'var' || v === true || v === 'true') {
          const { rows: [ay] } = await c.query(
            `SELECT value FROM game_config WHERE key='sur_savunma'`);
          const ham = ay && ay.value;
          degerler.push(Number(typeof ham === 'object' ? ham : JSON.parse(ham || '100')) || 100);
        } else degerler.push(0);
        continue;
      }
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

// Gün sonunu elle çalıştır (test için).
// Üç iş birlikte yapılır:
//   1) Süresi dolmuş işler tamamlanır (ağıl, tarla, doğa, üretim)
//   2) Karakter gün sonu: karnı doymayanlar özellik kaybeder
//   3) Beylik gün sonu: vergi toplanır, saygınlık güncellenir
async function gunSonu(pool, playerId) {
  await tx(pool, async c => { await kontrol(c, playerId); });

  const rapor = {};

  // 1) Otomatik işler: süresi dolanları bitir
  try {
    rapor.isler = await otomatik.tick(pool);
  } catch (e) {
    rapor.isler = { hata: e.message };
  }

  // 2) Karakter gün sonu
  try {
    rapor.karakter = await karakter.gunSonu(pool);
  } catch (e) {
    rapor.karakter = { hata: e.message };
  }

  // 3) Beylik gün sonu: vergi ve saygınlık
  try {
    rapor.beylik = await beylik.gunSonu(pool);
  } catch (e) {
    rapor.beylik = { hata: e.message };
  }

  await tx(pool, async c => {
    await kaydet(c, playerId, 'gunsonu', {
      isler: rapor.isler && rapor.isler.bitti,
      karakter: rapor.karakter && rapor.karakter.oyuncu,
      beylik: rapor.beylik && rapor.beylik.rapor ? rapor.beylik.rapor.length : 0
    });
  });

  return { tetiklendi: true, ...rapor, rapor };
}

// Yalnızca ürün kataloğu: hediye penceresi listeyi buradan tazeler
async function katalog(pool, playerId) {
  const c = await pool.connect();
  try {
    await kontrol(c, playerId);
    const { rows: urunler } = await c.query(
      `SELECT id, ad, simge, kategori FROM items ORDER BY kategori, ad`);
    return { urunler };
  } finally { c.release(); }
}

module.exports = { durum, hediyeVer, envanterSifirla, katalog, madenListe, madenRezerv, madenDoldur,
  fiyatListe, fiyatKaydet, REZERV_UST_SINIR, ayarKur, oyuncuDuzenle, beylikDuzenle, duyuru,
  secimIslem, gunSonu, tarifKaydet, tarifSil, silahKaydet, silahEkle, gorevVer, adminMi };
