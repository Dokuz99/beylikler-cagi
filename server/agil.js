// BEYLİKLER ÇAĞI - Ağıl: tavuk, koyun, inek, dana
// Hayvanlar beylikten satın alınır. Tavuk yumurta, koyun yün+süt, inek süt verir.
// Kesim: koyun 1-2 deri, inek 1 kg et + 1-2 deri, dana 1-3 kg et + 1-3 deri.
const inv = require('./inventory');
const { tx, ayar, sayi, duz } = inv;

const TURLER = {
  tavuk: { ad: 'Tavuk', simge: '🐔', kapasiteAnahtar: 'tavuk_kapasite', yedek: 6 },
  koyun: { ad: 'Koyun', simge: '🐑', kapasiteAnahtar: 'koyun_kapasite', yedek: 4 },
  inek:  { ad: 'İnek',  simge: '🐄', kapasiteAnahtar: 'inek_kapasite',  yedek: 4 },
  dana:  { ad: 'Dana',  simge: '🐂', kapasiteAnahtar: 'dana_kapasite',  yedek: 4 }
};

async function fiyatlar(c) {
  const ham = duz(await ayar(c, 'beylik_fiyatlari_cache', '{}'));
  return ham;
}

async function agilFiyat(c, beylikId) {
  const { rows: [b] } = await c.query(`SELECT agil_fiyat FROM beyliks WHERE id=$1`, [beylikId]);
  return b ? Number(b.agil_fiyat) : 500;
}

async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT p.beylik_id, b.ad AS beylik_ad, b.agil_fiyat, b.fiyatlar
         FROM players p JOIN beyliks b ON b.id=p.beylik_id WHERE p.id=$1`, [playerId]);
    const { rows: agillar } = await c.query(
      `SELECT * FROM agillar WHERE player_id=$1`, [playerId]);

    const kapasite = {};
    for (const [tur, t] of Object.entries(TURLER))
      kapasite[tur] = sayi(duz(await ayar(c, t.kapasiteAnahtar, t.yedek)));

    let hayvanlar = [];
    if (agillar.length) {
      const { rows } = await c.query(
        `SELECT tur, COUNT(*) AS adet FROM hayvanlar
          WHERE agil_id=$1 AND kesildi=FALSE GROUP BY tur`, [agillar[0].id]);
      hayvanlar = Object.entries(TURLER).map(([tur, t]) => {
        const mevcut = rows.find(r => r.tur === tur);
        return { tur, ad: t.ad, simge: t.simge, adet: mevcut ? Number(mevcut.adet) : 0,
          kapasite: kapasite[tur] };
      });
    }

    const f = p.fiyatlar || {};
    return {
      agilVar: agillar.length > 0,
      agil: agillar[0] || null,
      agilFiyat: Number(p.agil_fiyat),
      beylik: p.beylik_ad, beylik_id: p.beylik_id,
      hayvanlar,
      fiyatlar: {
        tavuk: Number(f.tavuk || 30), koyun: Number(f.koyun || 120),
        inek: Number(f.inek || 300), dana: Number(f.dana || 250)
      },
      kapasite,
      kurallar: {
        tavuk: 'Her gün yumurta verir',
        koyun: 'Her gün süt, 3 günde bir yün verir',
        inek: 'Her gün süt verir',
        dana: 'Kesilince 1-3 kg et ve 1-3 deri verir'
      }
    };
  } finally { c.release(); }
}

// Beylikten ağıl satın al
async function agilAl(pool, playerId) {
  return tx(pool, async c => {
    const limit = sayi(duz(await ayar(c, 'agil_limit', 1)));
    const { rows: [p] } = await c.query(
      `SELECT p.akce, p.beylik_id, b.agil_fiyat, b.ad AS beylik_ad
         FROM players p JOIN beyliks b ON b.id=p.beylik_id WHERE p.id=$1 FOR UPDATE`, [playerId]);
    const { rows: [mevcut] } = await c.query(
      `SELECT COUNT(*) AS n FROM agillar WHERE player_id=$1`, [playerId]);
    if (Number(mevcut.n) >= limit) throw new Error(`En fazla ${limit} ağıl alabilirsin`);
    const fiyat = Number(p.agil_fiyat);
    const { rowCount } = await c.query(
      `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [fiyat, playerId]);
    if (!rowCount) throw new Error(`Ağıl fiyatı ${fiyat} akçe, kasanda ${p.akce} var`);
    await c.query(`UPDATE beyliks SET hazine = hazine + $1 WHERE id=$2`, [fiyat, p.beylik_id]);
    const { rows: [a] } = await c.query(
      `INSERT INTO agillar (player_id, beylik_id) VALUES ($1,$2) RETURNING id`,
      [playerId, p.beylik_id]);
    return { agilId: a.id, fiyat, beylik: p.beylik_ad };
  });
}

// Beylikten hayvan satın al
async function hayvanAl(pool, playerId, tur) {
  if (!TURLER[tur]) throw new Error('Geçersiz hayvan');
  return tx(pool, async c => {
    const { rows: [a] } = await c.query(
      `SELECT a.*, b.fiyatlar, b.ad AS beylik_ad
         FROM agillar a JOIN beyliks b ON b.id=a.beylik_id
        WHERE a.player_id=$1 FOR UPDATE`, [playerId]);
    if (!a) throw new Error('Önce ağıl almalısın');

    const kapasite = sayi(duz(await ayar(c, TURLER[tur].kapasiteAnahtar, TURLER[tur].yedek)));
    const { rows: [mevcut] } = await c.query(
      `SELECT COUNT(*) AS n FROM hayvanlar WHERE agil_id=$1 AND tur=$2 AND kesildi=FALSE`,
      [a.id, tur]);
    if (Number(mevcut.n) >= kapasite)
      throw new Error(`Ağılda en fazla ${kapasite} ${TURLER[tur].ad.toLowerCase()} beslenir`);

    const f = a.fiyatlar || {};
    const fiyat = Number(f[tur] || 0);
    const { rowCount } = await c.query(
      `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [fiyat, playerId]);
    if (!rowCount) throw new Error(`Fiyat ${fiyat} akçe, akçen yetmiyor`);

    await c.query(`INSERT INTO hayvanlar (agil_id, tur) VALUES ($1,$2)`, [a.id, tur]);
    return { tur, fiyat, adet: Number(mevcut.n) + 1, kapasite };
  });
}

// Hayvan ürünlerini topla (günü gelmişse)
async function urunleriTopla(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [a] } = await c.query(`SELECT * FROM agillar WHERE player_id=$1`, [playerId]);
    if (!a) throw new Error('Önce ağıl almalısın');

    const bugun = new Date().toISOString().slice(0, 10);
    const { rows: hayvanlar } = await c.query(
      `SELECT * FROM hayvanlar WHERE agil_id=$1 AND kesildi=FALSE`, [a.id]);
    const alinan = {};

    for (const h of hayvanlar) {
      const gecti = !h.urun_gunu || h.urun_gunu < bugun;
      if (!gecti) continue;
      let item = null, adet = 0;
      if (h.tur === 'tavuk') { item = 'yumurta'; adet = 1; }
      else if (h.tur === 'koyun') { item = 'sut'; adet = 1; }
      else if (h.tur === 'inek') { item = 'sut'; adet = 1; }
      else continue;   // dana ürün vermez
      await inv.ekle(c, playerId, item, adet);
      await c.query(`UPDATE hayvanlar SET urun_gunu=CURRENT_DATE WHERE id=$1`, [h.id]);
      alinan[item] = (alinan[item] || 0) + adet;
    }

    // Koyun yünü: 3 günde bir
    const yunGun = sayi(duz(await ayar(c, 'koyun_yun_gun', 3)));
    for (const h of hayvanlar.filter(x => x.tur === 'koyun')) {
      const { rows: [k] } = await c.query(
        `SELECT 1 FROM calismalar WHERE player_id=$1 AND tip='yun_kesim'
          AND bitis > now() - ($2 || ' days')::interval LIMIT 1`, [playerId, yunGun]);
      if (k) break;
      await inv.ekle(c, playerId, 'yun', 1);
      await c.query(
        `INSERT INTO calismalar (player_id, tip, urun_id, arac_id, ucret, bitis, bitti, teslim)
         VALUES ($1,'yun_kesim','yun','el',0,now(),TRUE,TRUE)`, [playerId]);
      alinan['yun'] = (alinan['yun'] || 0) + 1;
    }

    return { alinan, hayvanSayisi: hayvanlar.length };
  });
}

// Hayvan kes: et ve deri
async function kes(pool, playerId, tur) {
  if (!TURLER[tur]) throw new Error('Geçersiz hayvan');
  if (tur === 'tavuk') throw new Error('Tavuk kesilmez');
  return tx(pool, async c => {
    const { rows: [a] } = await c.query(`SELECT * FROM agillar WHERE player_id=$1`, [playerId]);
    if (!a) throw new Error('Önce ağıl almalısın');
    const { rows: [h] } = await c.query(
      `SELECT * FROM hayvanlar WHERE agil_id=$1 AND tur=$2 AND kesildi=FALSE
        ORDER BY id LIMIT 1 FOR UPDATE`, [a.id, tur]);
    if (!h) throw new Error(`Ağılda ${TURLER[tur].ad.toLowerCase()} yok`);

    const aralik = async (anahtar, yedek) => {
      const ham = duz(await ayar(c, anahtar, yedek));
      try { const v = JSON.parse(ham); return [Number(v[0]), Number(v[1])]; }
      catch { return [Number(ham) || 1, Number(ham) || 1]; }
    };
    const rast = ([mn, mx]) => mn + Math.floor(Math.random() * (mx - mn + 1));

    const verilen = {};
    if (tur === 'koyun') {
      const deri = rast(await aralik('koyun_kesim_deri', '[1,2]'));
      await inv.ekle(c, playerId, 'deri', deri);
      verilen.deri = deri;
    } else if (tur === 'inek') {
      const et = sayi(duz(await ayar(c, 'inek_kesim_et', 1)));
      const deri = rast(await aralik('inek_kesim_deri', '[1,2]'));
      await inv.ekle(c, playerId, 'et', et);
      await inv.ekle(c, playerId, 'deri', deri);
      verilen.et = et; verilen.deri = deri;
    } else if (tur === 'dana') {
      const et = rast(await aralik('dana_kesim_et', '[1,3]'));
      const deri = rast(await aralik('dana_kesim_deri', '[1,3]'));
      await inv.ekle(c, playerId, 'et', et);
      await inv.ekle(c, playerId, 'deri', deri);
      verilen.et = et; verilen.deri = deri;
    }

    await c.query(`UPDATE hayvanlar SET kesildi=TRUE WHERE id=$1`, [h.id]);
    return { tur, verilen };
  });
}

module.exports = { durum, agilAl, hayvanAl, urunleriTopla, kes, TURLER };
