// BEYLİKLER ÇAĞI - Pazar: şimdilik yalnızca kendi beyliğinde
// Beylikler arası ticaret, ticaret yolları açıldığında devreye girecek.
// Beyliğin kendi ilanları (alet ve ürün) her zaman listede görünür.
const inv = require('./inventory');
const bildirim = require('./bildirim');
const { tx, ayar, duz } = inv;

async function ortakMi(c) {
  const ham = duz(await ayar(c, 'pazar_ortak', 'false'));
  return ham === 'true' || ham === 't';
}

async function yolAcikMi(c, a, b) {
  if (a === b) return true;
  const { rows } = await c.query(
    `SELECT 1 FROM ticaret_yollari
      WHERE acik = TRUE
        AND ((beylik_a=$1 AND beylik_b=$2) OR (beylik_a=$2 AND beylik_b=$1))`,
    [Math.min(a, b), Math.max(a, b)]);
  return rows.length > 0;
}

// Pazar listesi: kendi beyliğinin ilanları + (yol açıksa) erişilebilir beylikler
async function liste(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    // Pazar yalnızca BULUNDUĞUN beyliğin ilanlarını gösterir.
    // Ticaret yolu açılırsa o beyliklerin ilanları da eklenir.
    const { rows: [yer] } = await c.query(
      `SELECT COALESCE(bulundugu_beylik, beylik_id) AS yer_id FROM players WHERE id=$1`,
      [playerId]);
    const { rows: yollar } = await c.query(
      `SELECT beylik_a, beylik_b FROM ticaret_yollari
        WHERE acik = TRUE AND (beylik_a=$1 OR beylik_b=$1)`, [yer.yer_id]);
    const erisilebilir = [yer.yer_id, ...yollar.map(y =>
      y.beylik_a === yer.yer_id ? y.beylik_b : y.beylik_a)];

    // Aynı ürün + aynı fiyat tek satırda toplanır; satıcı bilgisi gösterilmez.
    const { rows } = await c.query(
      `SELECT pz.item_id, i.ad, i.simge, i.kategori, pz.fiyat,
              SUM(pz.adet) AS toplam
         FROM pazar pz
         JOIN items i ON i.id = pz.item_id
        WHERE pz.adet > 0 AND pz.beylik_id = ANY($1::int[])
        GROUP BY pz.item_id, i.ad, i.simge, i.kategori, pz.fiyat
        ORDER BY i.kategori DESC, i.ad, pz.fiyat`, [erisilebilir]);

    // Satılık ürünlerim: her ilan ayrı satır olarak görünür (iptal için)
    const benim = await c.query(
      `SELECT pz.id, pz.item_id, i.ad, i.simge, pz.fiyat, pz.adet
         FROM pazar pz JOIN items i ON i.id = pz.item_id
        WHERE pz.player_id=$1 AND pz.adet > 0 ORDER BY pz.created_at DESC`, [playerId]);

    // Beyliğin envanterinde satışa hazır ne var
    const beylikEnvanter = await inv.beylikListele(c, p.beylik_id);

    return { satirlar: rows, ilanlarim: benim.rows, ortak: await ortakMi(c),
      beylik_id: yer.yer_id, erisilebilir, beylikEnvanter };
  } finally { c.release(); }
}

async function uretimHaritasi(pool) {
  const c = await pool.connect();
  try {
    const { rows } = await c.query(
      `SELECT k.urun_id, STRING_AGG(b.ad, ', ' ORDER BY b.ad) AS beylikler
         FROM kaynaklar k JOIN beyliks b ON b.id = k.beylik_id
        GROUP BY k.urun_id`);
    const harita = {};
    for (const r of rows) harita[r.urun_id] = r.beylikler;
    return { harita };
  } finally { c.release(); }
}

async function beylikSat(pool, playerId, itemId, fiyat, adet) {
  fiyat = Number(fiyat); adet = Number(adet);
  if (!Number.isInteger(fiyat) || fiyat < 1) throw new Error('Geçersiz fiyat');
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    // Kasa kendi beyliğinden düşer; ilan bulunduğun beyliğin pazarına düşer.
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, COALESCE(bulundugu_beylik, beylik_id) AS yer_id
         FROM players WHERE id=$1`, [playerId]);
    await inv.beylikDus(c, p.beylik_id, itemId, adet);
    const { rows: [r] } = await c.query(
      `INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
       VALUES ($1,'beylik',$2,$3,$4) RETURNING id`, [p.yer_id, itemId, fiyat, adet]);
    return { ilanId: r.id };
  });
}

async function oyuncuSat(pool, playerId, itemId, fiyat, adet) {
  fiyat = Number(fiyat); adet = Number(adet);
  if (!Number.isInteger(fiyat) || fiyat < 1) throw new Error('Geçersiz fiyat');
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    // İlan BULUNDUĞUN beyliğe düşer; pazar o beyliği gösterir.
    const { rows: [p] } = await c.query(
      `SELECT COALESCE(bulundugu_beylik, beylik_id) AS yer_id
         FROM players WHERE id=$1`, [playerId]);
    await inv.dus(c, playerId, itemId, adet);
    const { rows: [r] } = await c.query(
      `INSERT INTO pazar (beylik_id, satici, player_id, item_id, fiyat, adet)
       VALUES ($1,'oyuncu',$2,$3,$4,$5) RETURNING id`,
      [p.yer_id, playerId, itemId, fiyat, adet]);
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'Ürün satışa kondu',
      mesaj: `${adet} adet · ${fiyat} akçe` });
    return { ilanId: r.id };
  });
}

// Kaynak: 'kendi' = oyuncunun akçesinden, 'beylik' = beylik kasasından
// 'kendi'  -> ürün oyuncunun çadırına (depo) eklenir
// 'beylik' -> ürün beylik envanterine eklenir
async function al(pool, playerId, itemId, fiyat, adet, kaynak = 'kendi') {
  fiyat = Number(fiyat); adet = Number(adet);
  if (!Number.isInteger(fiyat) || fiyat < 1) throw new Error('Geçersiz fiyat');
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  if (!['kendi', 'beylik'].includes(kaynak)) throw new Error('Geçersiz alım türü');

  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT akce, beylik_id FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    const tutar = fiyat * adet;

    if (kaynak === 'beylik') {
      // Beylik adına alımı TAHT SAHİBİ ya da DEFTERDAR yapar.
      // Defterdar öneri sunmaz; bey gibi tek adımda alır.
      await c.query('SAVEPOINT sp_taht');
      let beylikYetkili = false;
      try {
        const { rows: [t] } = await c.query(
          `SELECT player_id FROM taht WHERE beylik_id=$1`, [p.beylik_id]);
        beylikYetkili = !!t && Number(t.player_id) === Number(playerId);
        if (!beylikYetkili) {
          const { rows: [o] } = await c.query(
            `SELECT 1 FROM offices
              WHERE beylik_id=$1 AND player_id=$2 AND gorev='defterdar' AND aktif=TRUE
              LIMIT 1`, [p.beylik_id, playerId]);
          beylikYetkili = !!o;
        }
        await c.query('RELEASE SAVEPOINT sp_taht');
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT sp_taht');
        if (e.code !== '42P01') throw e;
      }
      if (!beylikYetkili)
        throw new Error('Beylik adına alımı yalnızca bey ya da defterdar yapar');
    }

    // PARA: beylik için kasasından, kendi için oyuncunun akçesinden
    if (kaynak === 'beylik') {
      const { rowCount } = await c.query(
        `UPDATE beyliks SET hazine = hazine - $1 WHERE id=$2 AND hazine >= $1`,
        [tutar, p.beylik_id]);
      if (!rowCount) throw new Error('Beylik kasasında yeterli akçe yok');
    } else {
      const { rowCount } = await c.query(
        `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [tutar, playerId]);
      if (!rowCount) throw new Error('Yeterli akçen yok');
    }

    // Yalnızca bulunduğun beyliğin ilanlarından alınabilir
    const { rows: [yer] } = await c.query(
      `SELECT COALESCE(bulundugu_beylik, beylik_id) AS yer_id FROM players WHERE id=$1`,
      [playerId]);
    const { rows } = await c.query(
      `SELECT id, satici, player_id, beylik_id, adet FROM pazar
        WHERE beylik_id=$1 AND item_id=$2 AND fiyat=$3 AND adet > 0
          AND NOT (satici='oyuncu' AND player_id=$4)
        ORDER BY random() FOR UPDATE`,
      [yer.yer_id, itemId, fiyat, playerId]);

    const toplam = rows.reduce((s, r) => s + Number(r.adet), 0);
    if (toplam < adet) {
      if (toplam > 0) {
        throw new Error(`Bu fiyattan sadece ${toplam} adet var; ${adet} istedin.`);
      }
      // Hiç satır yok: aynı beyilde mi, başka beyilde mi ayırt et.
      const { rows: [varMi] } = await c.query(
        `SELECT COALESCE(SUM(adet),0) AS n,
                STRING_AGG(DISTINCT b.ad, ', ') AS beylikler
           FROM pazar pz JOIN beyliks b ON b.id = pz.beylik_id
          WHERE pz.item_id=$1 AND pz.fiyat=$2 AND pz.adet > 0
            AND NOT (pz.satici='oyuncu' AND pz.player_id=$3)`,
        [itemId, fiyat, playerId]);
      if (Number(varMi && varMi.n) > 0) {
        throw new Error(`Bu ilan ${varMi.beylikler} pazarında; bulunduğun beyilde değil. `
          + 'Almak için o beyliğe gitmelisin.');
      }
      throw new Error(`Bu fiyattan (${fiyat} akçe) satılık ${itemId} kalmadı. `
        + 'Fiyat değişmiş ya da ilan tükenmiş olabilir; listeyi yenile.');
    }

    // Satın alma sırası karışıktır: ideal satıcı rastgele seçilir.
    let kalan = adet;
    for (const r of rows) {
      if (!kalan) break;
      const alinan = Math.min(kalan, Number(r.adet));
      if (alinan === Number(r.adet)) {
        await c.query(`DELETE FROM pazar WHERE id=$1`, [r.id]);
      } else {
        await c.query(`UPDATE pazar SET adet = adet - $1 WHERE id=$2`, [alinan, r.id]);
      }
      if (r.satici === 'beylik')
        await c.query(`UPDATE beyliks SET hazine = hazine + $1 WHERE id=$2`,
          [alinan * fiyat, r.beylik_id]);
      else
        await c.query(`UPDATE players SET akce = akce + $1 WHERE id=$2`,
          [alinan * fiyat, r.player_id]);
      kalan -= alinan;
    }

    // ÜRÜN: beylik için beylik envanterine.
    // Kendi alımında: kendi beyliğindeysen çadıra, DIŞINDAYSA doğrudan
    // envantere girer (başka beylikteyken çadırına bırakamazsın).
    let nereye;
    if (kaynak === 'beylik') {
      await inv.beylikEkle(c, p.beylik_id, itemId, adet);
      nereye = 'beylik';
    } else {
      const { rows: [yer] } = await c.query(
        `SELECT COALESCE(bulundugu_beylik, beylik_id) = beylik_id AS kendi
           FROM players WHERE id=$1`, [playerId]);
      const kendiYerinde = !!(yer && yer.kendi);

      if (!kendiYerinde) {
        // Kendi beyliğinde değil: ürün doğrudan envantere
        await inv.ekle(c, playerId, itemId, adet);
        nereye = 'envanter';
        await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'Satın aldın',
          mesaj: `${adet} adet · ${tutar} akçe ödendi · kendi beyliğinde olmadığın için envanterine kondu` });
        return { itemId, adet, tutar, kaynak, nereye };
      }

      const { rows: cadir } = await c.query(
        `SELECT 1 FROM cadirlar WHERE player_id=$1`, [playerId]);
      if (!cadir.length) throw new Error('Önce çadırını kurmalısın; ürün çadıra bırakılır');
      const { rows: [it] } = await c.query(`SELECT agirlik FROM items WHERE id=$1`, [itemId]);
      // Kapasite game_config'ten okunur; okunamazsa 5000 varsayılır.
      await c.query('SAVEPOINT sp_kap');
      let kapasite = 5000;
      try {
        const { rows: [kap] } = await c.query(
          `SELECT value FROM game_config WHERE key='cadir_depo_kapasite'`);
        if (kap) kapasite = Number(String(kap.value).replace(/^"|"$/g, '')) || 5000;
        await c.query('RELEASE SAVEPOINT sp_kap');
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT sp_kap');
        if (e.code !== '42P01' && e.code !== '42703') throw e;
      }
      const { rows: [w] } = await c.query(
        `SELECT COALESCE(SUM(d.adet * i.agirlik),0) AS w
           FROM depo d JOIN items i ON i.id = d.item_id WHERE d.player_id=$1`, [playerId]);
      if (Number(w.w) + Number(it.agirlik) * adet > kapasite)
        throw new Error(`Çadırın dolu (${Number(w.w).toFixed(0)}/${kapasite} birim)`);
      await c.query(
        `INSERT INTO depo (player_id, beylik_id, item_id, adet)
         SELECT $1, beylik_id, $2, $3 FROM players WHERE id=$1
         ON CONFLICT (player_id, item_id) DO UPDATE SET adet = depo.adet + EXCLUDED.adet`,
        [playerId, itemId, adet]);
      nereye = 'cadir';
    }

    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'Satın aldın',
      mesaj: `${adet} adet · ${tutar} akçe ödendi` });
    return { itemId, adet, tutar, kaynak, nereye };
  });
}

async function geriCek(pool, playerId, ilanId) {
  return tx(pool, async c => {
    const { rows: [r] } = await c.query(
      `SELECT * FROM pazar WHERE id=$1 FOR UPDATE`, [ilanId]);
    if (!r || Number(r.adet) === 0) throw new Error('İlan bulunamadı');
    if (r.satici === 'beylik') {
      await inv.beylikEkle(c, r.beylik_id, r.item_id, Number(r.adet));
    } else {
      if (r.player_id !== playerId) throw new Error('Bu ilan senin değil');
      await inv.ekle(c, playerId, r.item_id, Number(r.adet));
    }
    await c.query(`UPDATE pazar SET adet = 0 WHERE id=$1`, [ilanId]);
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'İlan iptal edildi',
      mesaj: `${Number(r.adet)} adet envanterine geri döndü` });
    return { iade: Number(r.adet) };
  });
}

module.exports = { liste, beylikSat, oyuncuSat, al, geriCek, uretimHaritasi,
  ortakMi, yolAcikMi };
