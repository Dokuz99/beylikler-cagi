// BEYLİKLER ÇAĞI - Beylik Merkezi: tarla, ağıl ve hayvan fiyatları
// Fiyatları beylik belirler. Şimdilik beyliğe kayıtlı her oyuncu
// değiştirebilir; divan sistemi gelince bu yetki daraltılacak.
const inv = require('./inventory');
const { tx, sayi, duz } = inv;
const ayar = inv.ayar;
// Ayar yaz: ortak tablo game_config, yoksa ekle
async function ayarKur(c, key, deger) {
  await c.query(
    `INSERT INTO game_config (key, value) VALUES ($1,$2)
     ON CONFLICT (key) DO UPDATE SET value = $2`, [key, deger]);
}

const KURALLAR = {
  tarla_fiyat: { min: 1, max: 5000, ad: 'Tarla fiyatı' },
  agil_fiyat:  { min: 1, max: 5000, ad: 'Ağıl fiyatı' },
  tavuk:       { min: 1, max: 2000, ad: 'Tavuk fiyatı' },
  koyun:       { min: 1, max: 2000, ad: 'Koyun fiyatı' },
  inek:        { min: 1, max: 5000, ad: 'İnek fiyatı' },
  dana:        { min: 1, max: 5000, ad: 'Dana fiyatı' }
};

// Yalnızca hayvanlar için satılık adet tutulur.
// Tarla ve ağıl her seferinde 1 adet satılır; beylik yalnızca fiyat belirler.
const ADETLER = {
  tavuk: { max: 999, ad: 'Tavuk adedi' },
  koyun: { max: 999, ad: 'Koyun adedi' },
  inek:  { max: 999, ad: 'İnek adedi' },
  dana:  { max: 999, ad: 'Dana adedi' }
};

// Yetkili mi? Tahtta oturan kişi ya da divandaki görevliler
async function yetkiliMi(c, beylikId, playerId) {
  try {
    const { rows: [t] } = await c.query(
      `SELECT player_id FROM taht WHERE beylik_id=$1`, [beylikId]);
    if (t && Number(t.player_id) === Number(playerId)) return true;
  } catch (e) { if (e.code !== '42P01') throw e; }
  try {
    const { rows: [o] } = await c.query(
      `SELECT 1 FROM offices WHERE beylik_id=$1 AND player_id=$2 AND aktif=TRUE`,
      [beylikId, playerId]);
    return !!o;
  } catch (e) { if (e.code !== '42P01') throw e; }
  return false;
}

async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [b] } = await c.query(
      `SELECT b.id, b.ad, b.hazine, b.tarla_fiyat, b.agil_fiyat, b.fiyatlar
         FROM players p JOIN beyliks b ON b.id = p.beylik_id WHERE p.id=$1`, [playerId]);
    if (!b) throw new Error('Oyuncunun beyliği bulunamadı');
    const f = b.fiyatlar || {};

    const tarlaSayi = await c.query(
      `SELECT COUNT(*) AS n FROM tarlalar WHERE player_id=$1`, [playerId])
      .catch(() => ({ rows: [{ n: 0 }] }));
    const agilSayi = await c.query(
      `SELECT COUNT(*) AS n FROM agillar WHERE player_id=$1`, [playerId])
      .catch(() => ({ rows: [{ n: 0 }] }));

    const limit = {
      tarla: sayi(duz(await ayar(c, 'tarla_limit', 2))),
      agil: sayi(duz(await ayar(c, 'agil_limit', 1))),
      kumes: sayi(duz(await ayar(c, 'kumes_limit', 1)))
    };

    const beylikEnvanter = await inv.beylikListele(c, b.id).catch(() => []);

    let madenler = [];
    await c.query(
      `SELECT i.id AS kod, i.ad, i.simge FROM kaynaklar k
         JOIN items i ON i.id = k.urun_id
        WHERE k.beylik_id=$1 AND k.tip='maden' ORDER BY i.ad`, [b.id])
      .then(r => { madenler = r.rows; })
      .catch(() => {});

    const satilan = await c.query(
      `SELECT tur, COUNT(*) AS n FROM beylik_satis WHERE beylik_id=$1 GROUP BY tur`, [b.id])
      .catch(() => ({ rows: [] }));
    const satilanMap = {};
    satilan.rows.forEach(x => { satilanMap[x.tur] = Number(x.n); });
    const adet = {};
    for (const tur of Object.keys(ADETLER)) {
      const ilan = sayi(duz(await ayar(c, `adet_${tur}`, 20)));
      adet[tur] = Math.max(0, ilan - (satilanMap[tur] || 0));
    }
    adet.tarla = 1;
    adet.agil = 1;

    const yetkili = await yetkiliMi(c, b.id, playerId);

    // Savas: hedef secilebilsin diye diger beylikler ve acik savaslar
    const digerBeylikler = await c.query(
      `SELECT id, ad FROM beyliks WHERE id <> $1 ORDER BY ad`, [b.id])
      .then(r => r.rows).catch(() => []);
    let acikSavaslar = [];
    try {
      const r = await c.query(
        `SELECT s.id, s.hedef_id, h.ad AS hedef_ad
           FROM savaslar s JOIN beyliks h ON h.id = s.hedef_id
          WHERE s.acan_id=$1 AND s.durum='acik' ORDER BY s.at`, [b.id]);
      acikSavaslar = r.rows;
    } catch (e) { acikSavaslar = []; }

    // Gorev merkezi: taht sahibi 'bey', divan uyesi kendi gorevi.
    let gorev = null, gorevAd = null, yetkiler = [];
    try {
      const t = await c.query(`SELECT player_id FROM taht WHERE beylik_id=$1`, [b.id]);
      if (t.rows[0] && Number(t.rows[0].player_id) === Number(playerId)) gorev = 'bey';
      if (!gorev) {
        const o = await c.query(
          `SELECT gorev FROM offices
            WHERE beylik_id=$1 AND player_id=$2 AND aktif=TRUE
            ORDER BY id DESC LIMIT 1`, [b.id, playerId]);
        if (o.rows[0]) gorev = o.rows[0].gorev;
      }
    } catch (e) { /* taht/offices yoksa gorev bos kalir */ }

    const onay = require('./onay');
    if (gorev) {
      gorevAd = onay.GOREV_AD[gorev] || gorev;
      yetkiler = gorev === 'bey'
        ? Object.keys(onay.ISLEM_AD)
        : (onay.YETKI[gorev] || []);
    }

    // Nöbetçiler: aktif (süresi dolmamış) nöbetçi sayısı ve katkıları.
    // Arayüz bu bilgiyi YALNIZCA sancakbeyine gösterir.
    let nobetci = 0;
    try {
      const nn = await c.query(
        `SELECT COALESCE(SUM(adet),0) AS n FROM nobetciler
          WHERE beylik_id=$1 AND bitis > now()`, [b.id]);
      nobetci = Number(nn.rows[0] ? nn.rows[0].n : 0) || 0;
    } catch (e) { if (e.code !== '42P01') throw e; }
    const nobetciSavunma = sayi(duz(await ayar(c, 'nobetci_savunma', 5)));
    const nobetciSaldiri = sayi(duz(await ayar(c, 'nobetci_saldiri', 5)));

    return {
      yetkili,
      gorev, gorevAd, yetkiler,
      nobetci, nobetciSavunma, nobetciSaldiri,
      islemAd: onay.ISLEM_AD,
      beylik: { id: b.id, ad: b.ad, hazine: Number(b.hazine),
        sur: Number(b.sur || 0) },
      fiyatlar: {
        tarla_fiyat: Number(b.tarla_fiyat),
        agil_fiyat: Number(b.agil_fiyat),
        tavuk: Number(f.tavuk || 30),
        koyun: Number(f.koyun || 120),
        inek: Number(f.inek || 300),
        dana: Number(f.dana || 250),
        // Kumes ayri alinir; tanimli degilse agil fiyatinin yarisi
        kumes_fiyat: sayi(duz(await ayar(c, 'kumes_fiyat',
          Math.max(1, Math.floor(Number(b.agil_fiyat) / 2)))))
      },
      adet,
      madenler,
      digerBeylikler,
      acikSavaslar,
      benim: { tarla: Number(tarlaSayi.rows[0].n), agil: Number(agilSayi.rows[0].n) },
      limit,
      beylikEnvanter,
      kurallar: KURALLAR
    };
  } finally { c.release(); }
}

// Fiyat değiştir: tarla, ağıl ya da hayvan
async function fiyatAyarla(pool, playerId, alan, deger) {
  const kural = KURALLAR[alan];
  if (!kural) throw new Error('Geçersiz fiyat alanı');
  const v = Number(deger);
  if (!Number.isInteger(v) || v < kural.min || v > kural.max)
    throw new Error(`${kural.ad} ${kural.min}-${kural.max} arasında olmalı`);

  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    // Fiyati yalnizca gorevli onerir; bey de degistirmez, onaylar.
    const onay = require('./onay');
    const y = await onay.yetkili(c, p.beylik_id, playerId, 'fiyat');
    if (!y.yetkili)
      throw new Error(`Fiyat değiştirme yetkin yok (${y.gorev ? onay.GOREV_AD[y.gorev] : 'görevsiz'})`);
    if (y.bey)
      throw new Error('Bey fiyat değiştirmez; divanın önerisini onaylar ya da reddeder');

    if (alan === 'tarla_fiyat' || alan === 'agil_fiyat') {
      await c.query(`UPDATE beyliks SET ${alan} = $1 WHERE id=$2`, [v, p.beylik_id]);
    } else {
      await c.query(
        `UPDATE beyliks SET fiyatlar = jsonb_set(fiyatlar, ARRAY[$1], to_jsonb($2::int))
          WHERE id=$3`, [alan, v, p.beylik_id]);
    }
    return { alan, deger: v };
  });
}

// Satılacak adedi ayarla (yalnızca yetkili)
async function adetAyarla(pool, playerId, alan, deger) {
  const kural = ADETLER[alan];
  if (!kural) throw new Error('Geçersiz adet alanı');
  const v = Number(deger);
  if (!Number.isInteger(v) || v < 0 || v > kural.max)
    throw new Error(`${kural.ad} 0-${kural.max} arasında olmalı`);

  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    // Yetki: divan görevi ya da bey. Görevliyse işlem beyin onayına düşer.
    const onay = require('./onay');
    const y = await onay.yetkili(c, p.beylik_id, playerId, 'fiyat');
    if (!y.yetkili)
      throw new Error(`Adet değiştirme yetkin yok (${y.gorev ? onay.GOREV_AD[y.gorev] : 'görevsiz'})`);
    if (y.bey)
      throw new Error('Bey adet belirlemez; divanın önerisini onaylar ya da reddeder');
    await ayarKur(c, `adet_${alan}`, String(v));
    return { alan, deger: v };
  });
}

// Bir satın alma gerçekleşince beylik_satis'a kayıt düş (adet takibi için)
async function satisKaydet(c, beylikId, tur) {
  try {
    await c.query(`INSERT INTO beylik_satis (beylik_id, tur) VALUES ($1,$2)`, [beylikId, tur]);
  } catch (e) { if (e.code !== '42P01') throw e; }
}

// Kalan adet yeterli mi?
async function adetKontrol(c, beylikId, tur) {
  const { rows: [s] } = await c.query(
    `SELECT COUNT(*) AS n FROM beylik_satis WHERE beylik_id=$1 AND tur=$2`, [beylikId, tur])
    .catch(e => { if (e.code === '42P01') return { rows: [{ n: 0 }] }; throw e; });
  const ilan = sayi(duz(await ayar(c, `adet_${tur}`, 20)));
  const kalan = ilan - Number(s.n);
  if (kalan <= 0) throw new Error(`Beylikte satılık ${tur} kalmadı`);
  return kalan;
}

module.exports = { durum, fiyatAyarla, adetAyarla, adetKontrol, satisKaydet, yetkiliMi, KURALLAR, ADETLER };
