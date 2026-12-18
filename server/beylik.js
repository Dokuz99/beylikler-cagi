// BEYLİKLER ÇAĞI - Beylik yönetimi: vergi, saygınlık, taht, kıtlık/hastalık
// Vergi oranını beylik %0-100 arasında ayarlar. Saygınlık her iş günü
// kasa durumu, kıtlık, hastalık ve savaş durumuna göre güncellenir.
const inv = require('./inventory');
const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

async function ayarlar(c) {
  return {
    kasaDolu: sayi(duz(await ayar(c, 'sayginlik_kasa_dolu', 150))),
    kasaBos: sayi(duz(await ayar(c, 'sayginlik_kasa_bos', 50))),
    kasaAdim: sayi(duz(await ayar(c, 'sayginlik_kasa_adim', 1))),
    kutlukAdim: sayi(duz(await ayar(c, 'sayginlik_kutluk_adim', 3))),
    hastalikAdim: sayi(duz(await ayar(c, 'sayginlik_hastalik_adim', 2))),
    savasAdim: sayi(duz(await ayar(c, 'sayginlik_savas_adim', 5))),
    ust: sayi(duz(await ayar(c, 'sayginlik_ust', 200)))
  };
}

// Saygınlığı değiştir ve geçmişe yaz
async function sayginlikDegistir(c, beylikId, degisim, sebep) {
  if (!degisim) return null;
  const a = await ayarlar(c);
  const { rows: [b] } = await c.query(
    `SELECT sayginlik FROM beyliks WHERE id=$1 FOR UPDATE`, [beylikId]);
  const yeni = Math.max(0, Math.min(a.ust, Number(b.sayginlik) + Number(degisim)));
  const gercek = yeni - Number(b.sayginlik);
  await c.query(`UPDATE beyliks SET sayginlik=$1 WHERE id=$2`, [yeni, beylikId]);
  if (gercek !== 0) {
    await c.query(
      `INSERT INTO sayginlik_log (beylik_id, degisim, sebep, yeni_deger)
       VALUES ($1,$2,$3,$4)`, [beylikId, gercek, sebep, yeni]);
  }
  return yeni;
}

// Beylik yönetim ekranı
async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    const { rows: [b] } = await c.query(
      `SELECT * FROM beyliks WHERE id=$1`, [p.beylik_id]);
    const { rows: [taht] } = await c.query(
      `SELECT t.player_id, pl.username FROM taht t
        LEFT JOIN players pl ON pl.id = t.player_id
        WHERE t.beylik_id=$1`, [p.beylik_id]);
    // id alani da gonderilir: kadilik sikayet listesi oyuncu secmek icin kullanir
    const { rows: oyuncu } = await c.query(
      `SELECT id, username, akce FROM players WHERE beylik_id=$1
        ORDER BY akce DESC LIMIT 50`,
      [p.beylik_id]);
    const { rows: log } = await c.query(
      `SELECT degisim, sebep, yeni_deger, at FROM sayginlik_log
        WHERE beylik_id=$1 ORDER BY at DESC LIMIT 10`, [p.beylik_id]);
    const { rows: [sayi2] } = await c.query(
      `SELECT COUNT(*) AS n FROM players WHERE beylik_id=$1`, [p.beylik_id]);

    return {
      beylik: {
        id: b.id, ad: b.ad, hazine: Number(b.hazine),
        sayginlik: Number(b.sayginlik), vergi_oran: Number(b.vergi_oran),
        kutluk: b.kutluk, hastalik: b.hastalik, savas: b.savas,
        // Sur: şehir savunmasına eklenen katkı (0 = sur yok)
        sur: Number(b.sur || 0)
      },
      taht: taht || null,
      oyuncular: oyuncu,
      oyuncuSayisi: Number(sayi2.n),
      sayginlikLog: log,
      // Son 50 divan işlemi: YALNIZCA bey görür (arayüz süzer).
      divanIslemler: await (async () => {
        const r = await c.query(
          `SELECT a.islem, a.ayrinti, a.at, pl.username AS isyen_ad
             FROM admin_log a LEFT JOIN players pl ON pl.id = a.player_id
            WHERE a.islem LIKE 'divan:%' AND (a.ayrinti->>'beylik')::int = $1
            ORDER BY a.at DESC LIMIT 50`, [p.beylik_id])
          .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });
        return r.rows;
      })(),
      // Beylik deposu: bey görür
      beylikStok: await inv.beylikListele(c, p.beylik_id).catch(() => []),
      ben: playerId,
      tahtta: !!taht && Number(taht.player_id) === Number(playerId),
      yetkili: !!taht && Number(taht.player_id) === Number(playerId)
    };
  } finally { c.release(); }
}

// Vergi oranı: yetki divan görevine bağlı. Görevliyse beyin onayına düşer.
async function vergiAyarla(pool, playerId, oran) {
  oran = Number(oran);
  if (!Number.isInteger(oran) || oran < 0 || oran > 100)
    throw new Error('Vergi oranı 0-100 arasında olmalı');
  const onay = require('./onay');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const y = await onay.yetkili(c, p.beylik_id, playerId, 'vergi');
    if (!y.yetkili)
      throw new Error(`Vergi değiştirme yetkin yok (${y.gorev ? onay.GOREV_AD[y.gorev] : 'görevsiz'})`);
    // Bey dogrudan degistirmez; yalnizca onaylar ya da reddeder.
    if (y.bey)
      throw new Error('Bey vergi oranını değiştirmez; divanın önerisini onaylar ya da reddeder');
    // Görevli: bey onayına düşer
    const { rows: [o] } = await c.query(
      `INSERT INTO beylik_onay (beylik_id, islem, veri, isteyen)
       VALUES ($1,'vergi',$2::jsonb,$3) RETURNING id`,
      [p.beylik_id, JSON.stringify({ oran }), playerId]);
    const { rows: [t] } = await c.query(
      `SELECT player_id FROM taht WHERE beylik_id=$1`, [p.beylik_id])
      .catch(e => { if (e.code !== '42P01') throw e; return { rows: [null] }; });
    if (t && t.player_id) await bildirim.ekle(c, { playerId: t.player_id, tur: 'islem',
      baslik: 'Onay bekleyen işlem', mesaj: `Vergi oranı %${oran} olarak önerildi` });
    return { onayBekliyor: true, onayId: o.id, vergi_oran: oran };
  });
}

// Tahta otur: yalnızca yönetici oturabilir (tek kişi oturur)
async function tahtaOtur(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username, admin FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (!p.admin) throw new Error('Tahta oturmak yönetici yetkisi ister');
    await c.query(
      `INSERT INTO taht (beylik_id, player_id) VALUES ($1,$2)
       ON CONFLICT (beylik_id) DO UPDATE SET player_id=EXCLUDED.player_id, oturdu=now()`,
      [p.beylik_id, playerId]);
    // Divanda bey görevini de üstlen
    await c.query(
      `UPDATE offices SET aktif=FALSE WHERE beylik_id=$1 AND gorev='bey'`, [p.beylik_id]);
    await c.query(
      `INSERT INTO offices (beylik_id, player_id, gorev, aktif)
       VALUES ($1,$2,'bey',TRUE)`, [p.beylik_id, playerId])
      .catch(e => { if (e.code !== '42P01') throw e; });
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Tahta oturuldu', mesaj: `${p.username} beyliğin tahtına oturdu` });
    return { taht: playerId, bey: true };
  });
}

// İstifa: kendi isteğiyle tahttan ve divan görevinden çekilir
async function istifa(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    const { rows: [t] } = await c.query(
      `SELECT player_id FROM taht WHERE beylik_id=$1`, [p.beylik_id]);
    if (!t || Number(t.player_id) !== Number(playerId))
      throw new Error('Tahtta oturmuyorsun');

    // Tahtı boşalt, divan görevini kapat
    await c.query(`DELETE FROM taht WHERE beylik_id=$1`, [p.beylik_id]);
    await c.query(
      `UPDATE offices SET aktif=FALSE WHERE beylik_id=$1 AND player_id=$2`,
      [p.beylik_id, playerId])
      .catch(e => { if (e.code !== '42P01') throw e; });

    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Tahttan çekilme', mesaj: `${p.username} tahttan istifa etti` });
    return { istifa: true };
  });
}

// Kıtlık / hastalık / savaş durumunu işaretle
async function durumAyarla(pool, playerId, alan, deger) {
  if (!['kutluk', 'hastalik', 'savas'].includes(alan))
    throw new Error('Geçersiz durum alanı');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const onay = require('./onay');
    const y = await onay.yetkili(c, p.beylik_id, playerId, 'durum');
    if (!y.yetkili)
      throw new Error(`Durum değiştirme yetkin yok (${y.gorev ? onay.GOREV_AD[y.gorev] : 'görevsiz'})`);
    const acik = deger === true || deger === 'true';
    // Bey dogrudan degistirmez; divanin onerisini onaylar.
    if (y.bey)
      throw new Error('Bey bu durumu değiştirmez; divanın önerisini onaylar ya da reddeder');
    const { rows: [o] } = await c.query(
      `INSERT INTO beylik_onay (beylik_id, islem, veri, isteyen)
       VALUES ($1,'durum',$2::jsonb,$3) RETURNING id`,
      [p.beylik_id, JSON.stringify({ alan, deger: acik }), playerId]);
    const { rows: [t] } = await c.query(
      `SELECT player_id FROM taht WHERE beylik_id=$1`, [p.beylik_id])
      .catch(e => { if (e.code !== '42P01') throw e; return { rows: [null] }; });
    if (t && t.player_id) await bildirim.ekle(c, { playerId: t.player_id, tur: 'islem',
      baslik: 'Onay bekleyen işlem', mesaj: `${alan}: ${acik ? 'açılsın' : 'kapansın'} önerisi` });
    return { onayBekliyor: true, onayId: o.id, alan, deger: acik };
  });
}

// Gün sonu: vergi topla ve saygınlığı güncelle

// --- MERKEZ AGILI: yalnizca Bey ve Defterdar gorur ---------------------------
const HAYVANLAR = ['tavuk', 'koyun', 'inek', 'dana'];
const HAYVAN_AD = { tavuk: 'Tavuk', koyun: 'Koyun', inek: 'İnek', dana: 'Dana' };

// Merkez agilindaki stogu getir; kayit yoksa 100 ile baslat
async function merkezAgil(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const onay = require('./onay');
    const y = await onay.yetkili(c, p.beylik_id, playerId, 'merkezagil').catch(() => ({ yetkili: false, gorev: null, beyMi: false }));
    // Bey gorur (onay verir), defterdar alir
    const { rows: [tp] } = await c.query(
      `SELECT player_id FROM taht WHERE beylik_id=$1`, [p.beylik_id]).catch(() => ({ rows: [null] }));
    const beyMi = !!(tp && Number(tp.player_id) === Number(playerId));
    const { rows: [b] } = await c.query(
      `SELECT id, ad, hazine FROM beyliks WHERE id=$1`, [p.beylik_id]);

    for (const t of HAYVANLAR) {
      await c.query(
        `INSERT INTO beylik_agil (beylik_id, hayvan_turu, adet) VALUES ($1,$2,100)
         ON CONFLICT (beylik_id, hayvan_turu) DO NOTHING`, [p.beylik_id, t]);
    }
    const { rows } = await c.query(
      `SELECT hayvan_turu, adet FROM beylik_agil WHERE beylik_id=$1`, [p.beylik_id]);
    const fiyat = sayi(duz(await ayar(c, 'merkez_hayvan_fiyat', 100)));
    const { rows: havuz } = await c.query(
      `SELECT tur, adet FROM beylik_hayvan WHERE beylik_id=$1`, [p.beylik_id])
      .catch(() => ({ rows: [] }));
    const havuzMap = {};
    for (const h of havuz) havuzMap[h.tur] = Number(h.adet);
    return {
      yetkili: !!(y.yetkili || beyMi), beyMi, gorev: y.gorev || null,
      beylik: b.ad, hazine: Number(b.hazine), fiyat,
      stok: await Promise.all(rows.map(async r => ({
        tur: r.hayvan_turu,
        ad: HAYVAN_AD[r.hayvan_turu] || r.hayvan_turu,
        adet: Number(r.adet),
        fiyat: sayi(duz(await ayar(c, 'merkez_fiyat_' + r.hayvan_turu, 100))),
        satisFiyat: sayi(duz(await ayar(c, 'merkez_satis_' + r.hayvan_turu, 150))),
        havuz: havuzMap[r.hayvan_turu] || 0
      })))
    };
  } finally { c.release(); }
}

// Defterdar merkez agilindan hayvan alir: hazineden duser, merkez stogu azalir
async function merkezAgilAl(pool, playerId, tur, adet) {
  adet = Number(adet);
  if (!HAYVANLAR.includes(tur)) throw new Error('Geçersiz hayvan');
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Adet en az 1 olmalı');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const onay = require('./onay');
    const y = await onay.yetkili(c, p.beylik_id, playerId, 'merkezagil');
    if (!y.yetkili)
      throw new Error('Merkez ağılından hayvan almaya yetkin yok');

    const { rows: [stok] } = await c.query(
      `SELECT adet FROM beylik_agil WHERE beylik_id=$1 AND hayvan_turu=$2 FOR UPDATE`,
      [p.beylik_id, tur]);
    if (!stok || Number(stok.adet) < adet)
      throw new Error(`Merkez ağılında yeterli ${HAYVAN_AD[tur]} yok`);

    const fiyat = sayi(duz(await ayar(c, 'merkez_hayvan_fiyat', 100)));
    const toplam = fiyat * adet;
    const { rows: [b] } = await c.query(
      `SELECT hazine FROM beyliks WHERE id=$1 FOR UPDATE`, [p.beylik_id]);
    if (Number(b.hazine) < toplam)
      throw new Error(`Beylik hazinesi yetersiz: ${toplam} akçe gerekiyor, hazinede ${b.hazine}`);

    await c.query(`UPDATE beyliks SET hazine = hazine - $1 WHERE id=$2`, [toplam, p.beylik_id]);
    await c.query(
      `UPDATE beylik_agil SET adet = adet - $1 WHERE beylik_id=$2 AND hayvan_turu=$3`,
      [adet, p.beylik_id, tur]);
    // Beylik merkezinin havuzuna ekle (beylik_hayvan): oyuncular buradan alir
    await c.query(
      `INSERT INTO beylik_hayvan (beylik_id, tur, adet) VALUES ($1,$2,$3)
       ON CONFLICT (beylik_id, tur) DO UPDATE SET adet = beylik_hayvan.adet + $3`,
      [p.beylik_id, tur, adet]);
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik', baslik: 'Merkez ağılından hayvan alındı',
      mesaj: `${adet} ${HAYVAN_AD[tur]} · ${toplam} akçe hazineden düştü` });
    return { tur, adet, toplam, fiyat };
  });
}

// Gun sonu: merkez agilina her turden +2
async function merkezAgilGun(pool) {
  const c = await pool.connect();
  try {
    const artis = sayi(duz(await ayar(c, 'merkez_hayvan_gunluk', 2)));
    const { rows: beylikler } = await c.query(`SELECT id FROM beyliks`);
    for (const b of beylikler) {
      for (const t of HAYVANLAR) {
        await c.query(
          `INSERT INTO beylik_agil (beylik_id, hayvan_turu, adet) VALUES ($1,$2,100)
           ON CONFLICT (beylik_id, hayvan_turu) DO UPDATE SET adet = beylik_agil.adet + $3`,
          [b.id, t, artis]).catch(() => {});
      }
    }
    return { islenen: beylikler.length };
  } finally { c.release(); }
}

async function gunSonu(pool) {
  const c = await pool.connect();
  try {
    const { rows: beylikler } = await c.query(`SELECT * FROM beyliks`);
    const a = await ayarlar(c);
    const rapor = [];
    for (const b of beylikler) {
      // 1) Vergi: beyliğe kayıtlı oyunculardan oran kadar kesilir
      const oran = Number(b.vergi_oran) || 0;
      let toplanan = 0;
      if (oran > 0) {
        const { rows: oyuncular } = await c.query(
          `SELECT id, akce FROM players WHERE beylik_id=$1`, [b.id]);
        for (const o of oyuncular) {
          const kesinti = Math.floor(Number(o.akce) * oran / 100);
          if (kesinti < 1) continue;
          await c.query(`UPDATE players SET akce = akce - $1 WHERE id=$2`, [kesinti, o.id]);
          toplanan += kesinti;
        }
        if (toplanan > 0)
          await c.query(`UPDATE beyliks SET hazine = hazine + $1 WHERE id=$2`,
            [toplanan, b.id]);
      }

      // 2) Saygınlık: kasa, kıtlık, hastalık, savaş
      const { rows: [g] } = await c.query(
        `SELECT hazine FROM beyliks WHERE id=$1`, [b.id]);
      let degisim = 0;
      const sebepParcalari = [];
      if (Number(g.hazine) >= a.kasaDolu) { degisim += a.kasaAdim; sebepParcalari.push('kasa dolu'); }
      else if (Number(g.hazine) < a.kasaBos) { degisim -= a.kasaAdim; sebepParcalari.push('kasa boş'); }
      if (b.kutluk) { degisim -= a.kutlukAdim; sebepParcalari.push('kıtlık'); }
      if (b.hastalik) { degisim -= a.hastalikAdim; sebepParcalari.push('hastalık'); }
      if (b.savas) { degisim -= a.savasAdim; sebepParcalari.push('savaş'); }
      const yeni = await sayginlikDegistir(c, b.id, degisim,
        sebepParcalari.length ? sebepParcalari.join(', ') : 'olağan gün');
      rapor.push({ beylik: b.ad, vergi: toplanan, sayginlik: yeni });
    }
    return { gunSonu: true, rapor };
  } finally { c.release(); }
}

module.exports = { merkezAgil, merkezAgilAl, merkezAgilGun, durum, vergiAyarla, tahtaOtur, istifa, durumAyarla, sayginlikDegistir,
  gunSonu, ayarlar };
