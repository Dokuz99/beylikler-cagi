// BEYLİKLER ÇAĞI - Seyahat: başka beyliğe gitme, konaklama, dönüş
// Kurallar: seyahat 1 saat sürer, meşgulken çıkılmaz, yolda iş yapılmaz.
// Kendi konutunun bulunduğu beyliğe gidişte han ücreti alınmaz; başkasında alınır.
const inv = require('./inventory');
const sureler = require('./sureler');
const bildirim = require('./bildirim');

async function adminMi(c, playerId) {
  const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [playerId]);
  return !!(p && p.admin);
}
// Yolculuk süresi: admin 3 saniye (seyahat_admin_sn), normal oyuncu 1 iş günü.
// İş günü ayarı game_config'teki is_gunu_saat değeridir (1 iş günü = 1 saat).
async function isGunuMs(c) {
  // Yolculuk suresi DAKIKA ayarindan okunur (seyahat_dk)
  return Math.max(1, await sureler.dk(c, 'seyahat_dk', 60)) * 60 * 1000;
}
// Yolculuk suresi: admin 3 saniye, normal oyuncu 1 is gunu.
async function sureHesapla(c, playerId, saat) {
  const ADMIN_MS = (sayi(duz(await ayar(c, 'admin_is_sn', 3))) || 3) * 1000;
  if (playerId) {
    const { rows: [p] } = await c.query(
      `SELECT admin FROM players WHERE id=$1`, [playerId])
      .catch(() => ({ rows: [null] }));
    if (p && p.admin) return ADMIN_MS;
  }
  return await isGunuMs(c);
}

const { tx, ayar, sayi, duz } = inv;

async function saat(c) { return sayi(duz(await ayar(c, 'seyahat_sure_saat', 1))); }
async function hanUcreti(c) { return sayi(duz(await ayar(c, 'han_ucret', 2))); }

// Oyuncunun nerede olduğu ve orada konutu var mı
async function nerede(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT p.id, p.beylik_id, p.bulundugu_beylik, p.busy_until, p.busy_reason,
            p.seyahat_bitis, p.seyahat_hedef, p.akce,
            kb.ad AS kendi_beylik, sb.ad AS bulundugu_ad
       FROM players p
       JOIN beyliks kb ON kb.id = p.beylik_id
       LEFT JOIN beyliks sb ON sb.id = p.bulundugu_beylik
      WHERE p.id=$1`, [playerId]);
  if (!p) return null;
  const { rows: konut } = await c.query(
    `SELECT 1 FROM konutlar WHERE player_id=$1 AND beylik_id=$2`,
    [playerId, p.bulundugu_beylik]);
  return { ...p, konut_var: konut.length > 0 };
}

async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const p = await nerede(c, playerId);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const yolda = p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date();
    const { rows: [hedef] } = p.seyahat_hedef
      ? await c.query(`SELECT ad FROM beyliks WHERE id=$1`, [p.seyahat_hedef])
      : { rows: [] };
    return {
      kendi_beylik: p.kendi_beylik, kendi_beylik_id: p.beylik_id,
      bulundugu: p.bulundugu_ad, bulundugu_id: p.bulundugu_beylik,
      konut_var: p.konut_var,
      han_ucreti: await hanUcreti(c),
      mesgul: p.busy_until && new Date(p.busy_until) > new Date() ? p.busy_reason : null,
      yolda: yolda ? { hedef: hedef ? hedef.ad : null, bitis: p.seyahat_bitis } : null
    };
  } finally { c.release(); }
}

// Beyliğe doğru yola çık (ücret alınmaz; yalnızca süre)
async function git(pool, playerId, beylikId) {
  return tx(pool, async c => {
    const p = await nerede(c, playerId);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (p.bulundugu_beylik === beylikId) throw new Error('Zaten bu beyliğin içindesin');
    if (p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date())
      throw new Error('Zaten yoldasın');
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün, önce işini bitir');

    const { rows: [b] } = await c.query(`SELECT id, ad FROM beyliks WHERE id=$1`, [beylikId]);
    if (!b) throw new Error('Beylik bulunamadı');

    const sure = await saat(c);
    const bitis = new Date(Date.now() + await sureHesapla(c, playerId));

    await c.query(
      `UPDATE players SET seyahat_bitis=$2, seyahat_hedef=$3,
              busy_until=$2, busy_reason=$4
        WHERE id=$1`, [playerId, bitis, beylikId, 'Seyahat: ' + b.ad]);
    return { hedef: b.ad, bitis, sure };
  });
}

// Yolculuk bittiğinde varış: konut yoksa han ücreti alınır
async function varis(pool, playerId) {
  return tx(pool, async c => {
    const p = await nerede(c, playerId);
    if (!p || !p.seyahat_bitis) throw new Error('Yolculuk bulunamadı');
    // Admin yolda beklemez; 3 saniyesi dolmadan da varış yapabilir.
    if (!(await adminMi(c, playerId)) && new Date(p.seyahat_bitis) > new Date())
      throw new Error('Yolculuk henüz bitmedi');

    const hedef = p.seyahat_hedef;
    if (!hedef) throw new Error('Hedef bulunamadı');

    // Kendi konutu olan beyliğe varışta ücret yok
    const { rows: konut } = await c.query(
      `SELECT 1 FROM konutlar WHERE player_id=$1 AND beylik_id=$2`, [playerId, hedef]);
    let ucret = 0;
    if (!konut.length) {
      ucret = await hanUcreti(c);
      if (ucret > 0) {
        if (Number(p.akce) < ucret) throw new Error(`Han ücreti ${ucret} akçe, kasanda ${p.akce} var`);
        await c.query(`UPDATE players SET akce = akce - $1 WHERE id=$2`, [ucret, playerId]);
      }
      await c.query(
        `INSERT INTO konaklamalar (player_id, beylik_id, ucret) VALUES ($1,$2,$3)`,
        [playerId, hedef, ucret]);
    }

    await c.query(
      `UPDATE players SET bulundugu_beylik=$2, seyahat_bitis=NULL, seyahat_hedef=NULL,
              busy_until=NULL, busy_reason=NULL
        WHERE id=$1`, [playerId, hedef]);
    // Yol boyunca biriken haydutluk bildirimleri varista gonderilir
    await kuyrukGonder(c, playerId);
    const { rows: [b] } = await c.query(`SELECT ad FROM beyliks WHERE id=$1`, [hedef]);
    return { varildi: b.ad, han_ucreti: ucret, konut_var: konut.length > 0 };
  });
}

// Kendi beyliğine dönüş: ücretsiz ve aynı süre
async function don(pool, playerId) {
  return tx(pool, async c => {
    const p = await nerede(c, playerId);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (p.bulundugu_beylik === p.beylik_id) throw new Error('Zaten kendi beyliğindesin');
    if (p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date())
      throw new Error('Zaten yoldasın');
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün, önce işini bitir');

    const sure = await isGunuMs(c) / (60 * 60 * 1000);
    const bitis = new Date(Date.now() + await sureHesapla(c, playerId));
    await c.query(
      `UPDATE players SET seyahat_bitis=$2, seyahat_hedef=$3,
              busy_until=$2, busy_reason='Dönüş'
        WHERE id=$1`, [playerId, bitis, p.beylik_id]);
    // Konaklama kaydını kapat
    await c.query(
      `UPDATE konaklamalar SET cikis=now()
        WHERE player_id=$1 AND cikis IS NULL`, [playerId]);
    return { hedef: p.kendi_beylik, bitis, sure };
  });
}

// --- YOLCULUK SOHBETI -------------------------------------------------------
// Aynı güzergâhta olanlar birbiriyle konuşur.
// Gidiş ve dönüş aynı odadır: Yeşilova->Karasu ile Karasu->Yeşilova ortak oda.
function odaSirala(a, b) {
  const x = Number(a), y = Number(b);
  return x < y ? { oda_a: x, oda_b: y } : { oda_a: y, oda_b: x };
}

// Oyuncunun şu anki güzergâhı: yoldaysa çıkış ve hedef beylik
async function güzergah(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT pl.id, pl.username, pl.beylik_id, pl.bulundugu_beylik,
            pl.seyahat_bitis, pl.seyahat_hedef,
            COALESCE(pl.bulundugu_beylik, pl.beylik_id) AS cikis_id
       FROM players pl WHERE pl.id=$1`, [playerId]);
  if (!p) throw new Error('Oyuncu bulunamadı');
  const yolda = p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date() && p.seyahat_hedef;
  if (!yolda) return { yolda: false, cikis_id: p.cikis_id, hedef_id: null,
                       username: p.username };
  return { yolda: true, cikis_id: p.cikis_id, hedef_id: Number(p.seyahat_hedef),
           bitis: p.seyahat_bitis, username: p.username };
}

// Odayı listele: aynı yolda olanların mesajları
async function sohbet(pool, playerId) {
  const c = await pool.connect();
  try {
    const g = await güzergah(c, playerId);
    if (!g.yolda) return { yolda: false, mesajlar: [], yoldakiler: [] };

    const oda = odaSirala(g.cikis_id, g.hedef_id);

    let mesajlar = [];
    try {
      const r = await c.query(
        `SELECT s.id, s.mesaj, s.at, pl.username
           FROM yol_sohbet s JOIN players pl ON pl.id = s.yazan
          WHERE ((s.oda_a=$1 AND s.oda_b=$2)
             OR (s.oda_a IS NULL AND LEAST(s.cikis_id, s.hedef_id)=$1
                 AND GREATEST(s.cikis_id, s.hedef_id)=$2))
            AND s.at > now() - interval '24 hours'
          ORDER BY s.at DESC LIMIT 100`, [oda.oda_a, oda.oda_b]);
      mesajlar = r.rows.reverse();
    } catch (e) { if (e.code !== '42P01') throw e; }

    // Aynı odadaki yoldaşlar: aynı çıkış ve hedefle yolda olanlar
    let yoldakiler = [];
    try {
      // Aynı odadaki yoldaşlar: çıkış ve hedef beylikleri aynı olan yolda oyuncular.
      // Tablo kısaltması kullanılmaz; alt sorguyla temiz okunur.
      const r = await c.query(
        `SELECT o.id, o.username, o.hedef_ad
           FROM (
             SELECT pl.id, pl.username,
                    COALESCE(pl.bulundugu_beylik, pl.beylik_id) AS cikis_id,
                    pl.seyahat_hedef AS hedef_id,
                    b.ad AS hedef_ad
               FROM players pl
               LEFT JOIN beyliks b ON b.id = pl.seyahat_hedef
              WHERE pl.seyahat_bitis IS NOT NULL AND pl.seyahat_bitis > now()
                AND pl.seyahat_hedef IS NOT NULL
           ) o
          WHERE LEAST(o.cikis_id, o.hedef_id) = $1
            AND GREATEST(o.cikis_id, o.hedef_id) = $2
          ORDER BY o.username`, [oda.oda_a, oda.oda_b]);
      yoldakiler = r.rows;
    } catch (e) { if (e.code !== '42P01') throw e; }

    const { rows: [cikis] } = await c.query(`SELECT ad FROM beyliks WHERE id=$1`, [g.cikis_id]);
    const { rows: [hedef] } = await c.query(`SELECT ad FROM beyliks WHERE id=$1`, [g.hedef_id]);

    return {
      yolda: true,
      ben: g.username,
      cikis: cikis ? cikis.ad : null,
      hedef: hedef ? hedef.ad : null,
      bitis: g.bitis,
      mesajlar,
      yoldakiler
    };
  } finally { c.release(); }
}

// Yol sohbetine mesaj yaz
async function sohbetYaz(pool, playerId, metin) {
  metin = String(metin || '').trim().slice(0, 300);
  if (!metin) throw new Error('Mesaj boş olamaz');
  return tx(pool, async c => {
    const g = await güzergah(c, playerId);
    if (!g.yolda) throw new Error('Yol sohbetine yalnızca yolda yazılır');
    const oda = odaSirala(g.cikis_id, g.hedef_id);
    await c.query(
      `INSERT INTO yol_sohbet (cikis_id, hedef_id, yazan, mesaj, oda_a, oda_b)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [g.cikis_id, g.hedef_id, playerId, metin, oda.oda_a, oda.oda_b]);
    return { mesaj: metin, at: new Date() };
  });
}

// --- HAYDUTLUK --------------------------------------------------------------
// Yolda olan oyuncu, aynı güzergâhtaki başka bir yolcuya saldırır.
// Güç + giyili silah saldırısı ile hedefin savunması karşılaştırılır.
// Kazanırsa soyulandan yüzde kadar akçe ve eşya alır; kaybederse hiçbir şey.
async function savasDegeri(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT guc, zeka, COALESCE(bulundugu_beylik, beylik_id) AS yer_id
       FROM players WHERE id=$1`, [playerId]);
  let saldiri = 0, savunma = 0, silahAdet = 0;

  // NOBETCI SAVUNMASI: haydutlukta sur değil, beyliğin nöbetçileri korur.
  // Her nöbetçi +5 savunma ve +5 saldırı verir; süresi dolanlar sayılmaz.
  let nobetci = 0;
  try {
    const r = await c.query(
      `SELECT COUNT(*) AS n FROM nobetciler
        WHERE beylik_id=$1 AND bitis > now()`, [p.yer_id]);
    nobetci = Number(r.rows[0] ? r.rows[0].n : 0) || 0;
  } catch (e) { if (e.code !== '42P01') throw e; }
  const nobetSavunma = nobetci * sayi(duz(await ayar(c, 'nobetci_savunma', 5)));
  try {
    const r = await c.query(
      `SELECT COALESCE(SUM(s.saldiri),0) AS sal, COALESCE(SUM(s.savunma),0) AS sav,
              COUNT(*) AS adet
         FROM giyilenler g JOIN savas_silahlari s ON s.item_id = g.item_id
        WHERE g.player_id=$1`, [playerId]);
    saldiri = Number(r.rows[0].sal); savunma = Number(r.rows[0].sav);
    silahAdet = Number(r.rows[0].adet);
  } catch (e) { if (e.code !== '42P01') throw e; }

  const taban = sayi(duz(await ayar(c, 'savas_taban_hasar', 10)));
  const gucEtki = Number(duz(await ayar(c, 'savas_guc_etkisi', 0.04))) || 0.04;
  const zekaEtki = Number(duz(await ayar(c, 'savas_zeka_etkisi', 0.02))) || 0.02;
  const guc = Number(p.guc) || 0, zeka = Number(p.zeka) || 0;
  return {
    guc, silahAdet, nobetci,
    // Eşyası olmayan taraf için hesap yapılmaz: sonuç rastgele olur.
    essiz: silahAdet === 0,
    saldiri: taban + saldiri + Math.round(guc * gucEtki) + nobetSavunma,
    savunma: savunma + Math.round(zeka * zekaEtki) + nobetSavunma
  };
}

// Sefer başına bir haydutluk hakkı var mı?
// Aynı yolculukta (seyahat_bitis aynı) ikinci kez saldırı yapılamaz.
async function haydutlukHakki(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT seyahat_bitis FROM players WHERE id=$1`, [playerId]);
  if (!p || !p.seyahat_bitis) return { var: false, sebep: 'Yolda değilsin' };

  const r = await c.query(
    `SELECT 1 FROM haydutluk h
       JOIN players pl ON pl.id = h.haydut
      WHERE h.haydut = $1 AND pl.seyahat_bitis = $2
      LIMIT 1`, [playerId, p.seyahat_bitis])
    .catch(e => { if (e.code === '42P01') return { rowCount: 0 }; throw e; });
  if (r.rowCount) return { var: false, sebep: 'Bu seferde haydutluk hakkını kullandın' };
  return { var: true };
}

// Hedefi sistem seçer: aynı güzergâhta yolda olan başka bir oyuncu.
async function hedefBul(c, playerId, cikis_id, hedef_id) {
  const oda = odaSirala(cikis_id, hedef_id);
  const { rows } = await c.query(
    `SELECT o.id, o.username
       FROM (
         SELECT pl.id, pl.username,
                COALESCE(pl.bulundugu_beylik, pl.beylik_id) AS cikis_id,
                pl.seyahat_hedef AS hedef_id
           FROM players pl
          WHERE pl.id <> $3
            AND pl.seyahat_bitis IS NOT NULL AND pl.seyahat_bitis > now()
            AND pl.seyahat_hedef IS NOT NULL
       ) o
      WHERE LEAST(o.cikis_id, o.hedef_id) = $1
        AND GREATEST(o.cikis_id, o.hedef_id) = $2
      ORDER BY random() LIMIT 1`, [oda.oda_a, oda.oda_b, Number(playerId)])
    .catch(() => ({ rows: [] }));
  return rows[0] || null;
}

async function haydutluk(pool, playerId, hedefId) {
  return tx(pool, async c => {
    const g = await güzergah(c, playerId);
    if (!g.yolda) throw new Error('Haydutluk yalnızca yolda yapılır');

    // Sefer başına yalnızca bir haydutluk yapılır
    const hak = await haydutlukHakki(c, playerId);
    if (!hak.var) throw new Error(hak.sebep);

    // Hedefi sistem seçer: aynı güzergâhta başka bir yolcu.
    // Elden hedef verilse bile yok sayılır.
    const secilen = await hedefBul(c, playerId, g.cikis_id, g.hedef_id);
    if (!secilen) throw new Error('Aynı yolda saldırabileceğin kimse yok');
    hedefId = Number(secilen.id);

    const { rows: [b] } = await c.query(
      `SELECT akce, username FROM players WHERE id=$1 FOR UPDATE`, [hedefId]);
    if (!b) throw new Error('Hedef bulunamadı');
    const { rows: [a] } = await c.query(
      `SELECT username FROM players WHERE id=$1`, [playerId]);

    const ben = await savasDegeri(c, playerId);
    const o = await savasDegeri(c, hedefId);

    // Taraflardan birinde savaş eşyası (silah/giysi) yoksa hesap yapılmaz:
    // sonuç tamamen rastgele. İkisinde de varsa güç, zeka, eşya ve
    // hedefin bulunduğu beyliğin SURU karşılaştırılır.
    const essizVar = ben.essiz || o.essiz;
    let sans;
    if (essizVar) {
      sans = 50;   // eşyasız taraf: yazı tura
    } else {
      // o.savunma zaten suru içeriyor (savasDegeri ekler)
      const fark = ben.saldiri - o.savunma;
      sans = Math.max(5, Math.min(95, 50 + fark));
    }
    const basarili = Math.floor(Math.random() * 100) < sans;

    const oran = Math.max(0, Math.min(100,
      sayi(duz(await ayar(c, 'haydut_oran', 33)))));
    let alinanAkce = 0;
    const alinanEsya = {};

    if (basarili) {
      // Akçenin payı
      alinanAkce = Math.floor(Number(b.akce) * oran / 100);
      if (alinanAkce > 0) {
        await c.query(`UPDATE players SET akce = akce - $1 WHERE id=$2`, [alinanAkce, hedefId]);
        await c.query(`UPDATE players SET akce = akce + $1 WHERE id=$2`, [alinanAkce, playerId]);
      }
      // Envanterdeki ürünlerin payı
      const { rows: esyalar } = await c.query(
        `SELECT item_id, qty FROM inventory WHERE player_id=$1 AND qty > 0`, [hedefId]);
      for (const e of esyalar) {
        const pay = Math.floor(Number(e.qty) * oran / 100);
        if (pay < 1) continue;
        // Transfer SAVEPOINT icinde: biri patlarsa yalnizca o adim geri
        // alinir, islem blogu "aborted" durumuna dusmez.
        let alindi = false;
        await c.query('SAVEPOINT yagma');
        try {
          await inv.dus(c, hedefId, e.item_id, pay);
          await inv.ekle(c, playerId, e.item_id, pay);
          await c.query('RELEASE SAVEPOINT yagma');
          alindi = true;
        } catch (err) {
          await c.query('ROLLBACK TO SAVEPOINT yagma');
        }
        if (alindi) alinanEsya[e.item_id] = pay;
      }
    }

    // Kayit: tablo yoksa (42P01) savepoint ile geri alinir, islem devam eder.
    await c.query('SAVEPOINT kayit');
    try {
      await c.query(
        `INSERT INTO haydutluk (haydut, hedef, basarili, akce, esyalar, guc_haydut, guc_hedef)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)`,
        [playerId, hedefId, basarili, alinanAkce, JSON.stringify(alinanEsya),
         ben.saldiri, o.savunma]);
      await c.query('RELEASE SAVEPOINT kayit');
    } catch (e) {
      await c.query('ROLLBACK TO SAVEPOINT kayit');
      if (e.code !== '42P01') throw e;
    }

    const esyaAdet = Object.values(alinanEsya).reduce((t, n) => t + n, 0);

    // Bildirimler seyahat bitince gonderilir: kuyruga yazilir.
    // (Kuyruk tablosu yoksa eski davranis: hemen gonderilir.)
    const haydutMesaj = basarili
      ? `${b.username} soyuldu · alınan: ${alinanAkce} akçe`
        + (esyaAdet ? `, ${esyaAdet} parça eşya` : '')
        + ` · saldırın ${ben.saldiri}, savunması ${o.savunma}`
      : `${b.username} direndi · saldırın ${ben.saldiri}, savunması ${o.savunma}`
        + (ben.essiz || o.essiz ? ' · eşya yok, sonuç rastgele' : '');
    const hedefMesaj = basarili
      ? `${a.username} seni soyda · kayıp: ${alinanAkce} akçe`
        + (esyaAdet ? `, ${esyaAdet} parça eşya` : '')
        + ` · saldırısı ${ben.saldiri}, savunman ${o.savunma}`
      : `${a.username} sana saldırdı ama başaramadı`
        + ` · saldırısı ${ben.saldiri}, savunman ${o.savunma}`;

    let kuyrugaYazildi = false;
    await c.query('SAVEPOINT kuyruk');
    try {
      await c.query(
        `INSERT INTO yol_bildirim_kuyruk (player_id, baslik, mesaj)
         VALUES ($1,$2,$3), ($4,$5,$6)`,
        [playerId, basarili ? 'Haydutluk başarılı' : 'Haydutluk gerçekleşmedi',
         haydutMesaj, hedefId, basarili ? 'Soyuldun' : 'Saldırıya direndin',
         hedefMesaj]);
      await c.query('RELEASE SAVEPOINT kuyruk');
      kuyrugaYazildi = true;
    } catch (e) {
      await c.query('ROLLBACK TO SAVEPOINT kuyruk');
      if (e.code !== '42P01') throw e;
    }

    if (!kuyrugaYazildi) {
      await bildirim.ekle(c, { playerId, tur: 'islem',
        baslik: basarili ? 'Haydutluk başarılı' : 'Haydutluk gerçekleşmedi',
        mesaj: haydutMesaj });
      await bildirim.ekle(c, { playerId: hedefId, tur: 'islem',
        baslik: basarili ? 'Soyuldun' : 'Saldırıya direndin', mesaj: hedefMesaj });
    }

    // KADIYA İLET: haydutluk bir suçtur, cezayı kadı belirler.
    // Beyliğin kadısına kişisel bildirim gider; kadı karar verir.
    try {
      const { rows: kadilar } = await c.query(
        `SELECT player_id FROM offices
          WHERE beylik_id=$1 AND gorev='kadi' AND aktif=TRUE`, [g.beylik_id]);
      for (const kd of kadilar) {
        await bildirim.ekle(c, { playerId: kd.player_id, tur: 'islem',
          baslik: 'Haydutluk ihbarı',
          mesaj: `${a.username}, ${b.username} kişisine haydutluk yaptı`
            + (basarili ? ` ve ${alinanAkce} akçe aldı` : ' ama başaramadı')
            + '. Cezayı sen belirle.' });
      }
    } catch (e) { /* offices yoksa sessiz */ }
    return { basarili, hedef: b.username, akce: alinanAkce,
      esyaAdet, esyalar: alinanEsya, sans,
      sonuc: basarili
        ? `${b.username} soyuldu · ${alinanAkce} akçe`
          + (esyaAdet ? ` ve ${esyaAdet} parça eşya` : '') + ' alındı'
        : `${b.username} direndi · hiçbir şey alınamadı`,
      // Sonuç bildirimi seyahat bitince gidecek
      bildirim: 'Seyahat bitince bildirilecek' };
  });
}

// Yolculuk bitince bekleyen haydutluk bildirimlerini gonder.
async function kuyrukGonder(c, playerId) {
  try {
    const { rows } = await c.query(
      `SELECT id, baslik, mesaj FROM yol_bildirim_kuyruk WHERE player_id=$1
        ORDER BY id`, [playerId]);
    for (const k of rows) {
      await bildirim.ekle(c, { playerId, tur: 'islem',
        baslik: k.baslik, mesaj: k.mesaj });
    }
    if (rows.length)
      await c.query(`DELETE FROM yol_bildirim_kuyruk WHERE player_id=$1`, [playerId]);
    return rows.length;
  } catch (e) {
    if (e.code === '42P01') return 0;
    throw e;
  }
}

// 24 saatten eski yol sohbeti mesajlarini sil.
// Otomatik dongude cagrilir; sohbet kendiliginden temizlenir.
async function sohbetTemizle(pool) {
  const c = await pool.connect();
  try {
    const r = await c.query(
      `DELETE FROM yol_sohbet WHERE at < now() - interval '24 hours'`);
    return { silinen: r.rowCount || 0 };
  } catch (e) {
    if (e.code === '42P01') return { silinen: 0 };
    throw e;
  } finally { c.release(); }
}

module.exports = { durum, git, varis, don, nerede,
  sohbet, sohbetYaz, güzergah, haydutluk, sohbetTemizle, kuyrukGonder };
