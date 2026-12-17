// BEYLİKLER ÇAĞI - Meslekler ve atölye
// Oyuncu bir meslek seçer; şartlar ve ücretler tutmalıdır.
// Atölyede tarife göre üretim yapılır: malzeme envanter/çadırdan düşer,
// üretim belirli iş günü sürer ve iş bitince ürün envantere girer.
const inv = require('./inventory');
const sureler = require('./sureler');
const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

// Meslek tanımları: şartlar ve ücretler game_config'ten okunur
const MESLEKLER = {
  kasap:   { ad: 'Kasap',   simge: '🥩', gerek: ['guc', 'zeka'],         aciklama: 'Et ve butu porsiyona çevirir' },
  terzi:   { ad: 'Terzi',   simge: '🧵', gerek: ['karizma', 'zeka'],     aciklama: 'Deri ve yünden giysi üretir' },
  demirci: { ad: 'Demirci', simge: '🔨', gerek: ['guc', 'zeka'],         aciklama: 'Alet, zırh, mızrak ve kılıç üretir' },
  sarraf:  { ad: 'Sarraf',  simge: '💍', gerek: ['zeka', 'karizma'],     aciklama: 'Madenlerden takı üretir' },
  marangoz:{ ad: 'Marangoz', simge: '🪚', gerek: ['guc', 'zeka'],         aciklama: 'Odundan sopa, sepet, kayık, kürek ve kalkan yapar' },
  firinci: { ad: 'Fırıncı', simge: '🍞', gerek: ['guc', 'zeka'],          aciklama: 'Buğdaydan ekmek yapar' },
  doktor:  { ad: 'Doktor',  simge: '⚕️', gerek: ['zeka', 'karizma'],     aciklama: 'Hastalıkları iyileştirir' }
};

// Oyuncu kendi beyliğinin içinde mi?
// Atölye listesi her yerde görünür, ama "Üret" yalnızca kendi beyliğinde çalışır.
async function yerindeMi(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT beylik_id, COALESCE(bulundugu_beylik, beylik_id) AS yer_id
       FROM players WHERE id=$1`, [playerId]);
  if (!p) throw new Error('Oyuncu bulunamadı');
  return Number(p.beylik_id) === Number(p.yer_id);
}
async function yerKontrol(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT admin FROM players WHERE id=$1`, [playerId]);
  if (p && p.admin) return;   // admin her yerden üretim yapar
  // Zindan: ceza suresi boyunca uretim yapilamaz
  const hukuk = require('./hukuk');
  await hukuk.zindanKontrol(c, playerId);
  if (!(await yerindeMi(c, playerId)))
    throw new Error('Atölyen kendi beyliğinde; uzaktan üretim yapamazsın. Önce kendi beyliğine dön.');
}

async function anahtar(c, meslek, alan) {
  return sayi(duz(await ayar(c, `meslek_${meslek}_${alan}`, 0)));
}

// Meslek şartlarını ve ücretini oku
async function kurallar(c, meslek) {
  const m = MESLEKLER[meslek];
  if (!m) throw new Error('Bilinmeyen meslek');
  const gerek = {};
  for (const alan of m.gerek) gerek[alan] = await anahtar(c, meslek, alan);
  return { gerek, ucret: await anahtar(c, meslek, 'ucret'), ad: m.ad, simge: m.simge,
    aciklama: m.aciklama };
}

// Doktor kontenjanı: her N oyuncuya 1 doktor
async function doktorKontenjan(c) {
  const { rows: [o] } = await c.query(`SELECT COUNT(*) AS n FROM players`);
  const { rows: [d] } = await c.query(
    `SELECT COUNT(*) AS n FROM players WHERE meslek='doktor'`);
  const bolen = sayi(duz(await ayar(c, 'meslek_doktor_kontenjan', 50)));
  const kapasite = Math.max(1, Math.floor(Number(o.n) / bolen));
  return { kapasite, dolu: Number(d.n), yerVar: Number(d.n) < kapasite };
}

// Meslek ekranı: mevcut meslek, seçilebilir meslekler, atölye tarifleri, süren üretim
async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT p.id, p.username, p.meslek, p.guc, p.zeka, p.karizma, p.akce,
              p.busy_until, p.busy_reason
         FROM players p WHERE p.id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    const liste = [];
    for (const kod of Object.keys(MESLEKLER)) {
      const k = await kurallar(c, kod);
      const uygun = Object.entries(k.gerek)
        .every(([alan, deger]) => Number(p[alan]) >= Number(deger));
      const ek = kod === 'doktor' ? await doktorKontenjan(c) : null;
      liste.push({
        kod, ad: k.ad, simge: k.simge, aciklama: k.aciklama,
        gerek: k.gerek, ucret: k.ucret, uygun,
        akceYeter: Number(p.akce) >= k.ucret,
        secili: p.meslek === kod,
        kontenjan: ek
      });
    }

    // Atölye: kendi mesleğinin tarifleri ve malzeme durumu
    let tarifler = [];
    if (p.meslek && MESLEKLER[p.meslek]) {
      const { rows } = await c.query(
        `SELECT t.urun_id, t.malzeme, t.sure_gun, t.gerek_guc, t.gerek_zeka,
                i.ad, i.simge,
                (SELECT qty FROM inventory WHERE player_id=$2 AND item_id=t.urun_id) AS elde
           FROM uretim_tarifleri t JOIN items i ON i.id = t.urun_id
          WHERE t.meslek=$1 ORDER BY t.sure_gun, i.ad`, [p.meslek, playerId]);
      for (const r of rows) {
        const malzeme = malzemeDuzelt(r.malzeme);
        const eksik = [];
        // Kaç adet üretilebilir? Her malzemenin eldeki miktarı / gereken miktar.
        // En kısıtlı malzeme üst sınırı belirler.
        let yapilabilirAdet = null;
        const malzemeDurum = [];
        for (const [malz, adet] of Object.entries(malzeme)) {
          const elde = await malzemeMiktar(c, playerId, malz);
          const gereken = Number(adet);
          const kac = Math.floor(elde / gereken);
          malzemeDurum.push({ malz, gereken, elde, kac });
          if (kac < 1) eksik.push(`${malz} (gereken ${gereken}, elde ${elde})`);
          yapilabilirAdet = yapilabilirAdet === null ? kac : Math.min(yapilabilirAdet, kac);
        }
        tarifler.push({ ...r, malzeme, malzemeDurum, eksik,
          yapilabilir: eksik.length === 0,
          yapilabilirAdet: Math.max(0, yapilabilirAdet || 0) });
      }
    }

    const { rows: uretimler } = await c.query(
      `SELECT id, tip, urun_id, bitis, bitti FROM calismalar
        WHERE player_id=$1 AND tip LIKE 'uretim:%' AND bitti=FALSE
        ORDER BY bitis`, [playerId]);

    return {
      meslek: p.meslek, meslekAd: p.meslek && MESLEKLER[p.meslek] ? MESLEKLER[p.meslek].ad : null,
      uretimEkDk: sayi(duz(await ayar(c, 'uretim_ek_dk', 10))),
      ozellik: { guc: Number(p.guc), zeka: Number(p.zeka), karizma: Number(p.karizma) },
      akce: Number(p.akce),
      meslekler: liste,
      tarifler,
      uretimler,
      mesgul: p.busy_until && new Date(p.busy_until) > new Date() ? p.busy_reason : null
    };
  } finally { c.release(); }
}

// KERESTE oyundan kaldırıldı. Eski tarif kayıtlarında kereste kalırsa
// oduna çevrilir; böylece eski veritabanı da yeni kuralla çalışır.
function malzemeDuzelt(malzeme) {
  if (!malzeme || typeof malzeme !== 'object') return malzeme || {};
  if (!Object.prototype.hasOwnProperty.call(malzeme, 'kereste')) return malzeme;
  const yeni = {};
  for (const [k, v] of Object.entries(malzeme)) {
    const anahtar = (k === 'kereste') ? 'odun' : k;
    yeni[anahtar] = Number(yeni[anahtar] || 0) + Number(v || 0);
  }
  return yeni;
}

// Malzemenin eldeki toplam miktarı (envanter + çadır)
async function malzemeMiktar(c, playerId, itemId) {
  const { rows: [r] } = await c.query(
    `SELECT COALESCE((SELECT qty FROM inventory WHERE player_id=$1 AND item_id=$2),0)
          + COALESCE((SELECT adet FROM depo WHERE player_id=$1 AND item_id=$2),0) AS toplam`,
    [playerId, itemId]);
  return Number(r ? r.toplam : 0);
}

// Malzeme envanterde ya da çadırda var mı
async function notlar_malzeme(c, playerId, itemId, adet) {
  const { rows: [r] } = await c.query(
    `SELECT
       COALESCE((SELECT qty FROM inventory WHERE player_id=$1 AND item_id=$2), 0)
     + COALESCE((SELECT adet FROM depo WHERE player_id=$1 AND item_id=$2), 0) AS toplam`,
    [playerId, itemId]);
  return Number(r ? r.toplam : 0) >= adet;
}

// Malzemeyi önce çadırdan, sonra envanterden düş
async function malzemeDus(c, playerId, itemId, adet) {
  let kalan = Number(adet);
  const { rows: [d] } = await c.query(
    `SELECT adet FROM depo WHERE player_id=$1 AND item_id=$2 FOR UPDATE`, [playerId, itemId]);
  if (d) {
    const al = Math.min(kalan, Number(d.adet));
    if (al === Number(d.adet)) {
      await c.query(`DELETE FROM depo WHERE player_id=$1 AND item_id=$2`, [playerId, itemId]);
    } else {
      await c.query(`UPDATE depo SET adet = adet - $3 WHERE player_id=$1 AND item_id=$2`,
        [playerId, itemId, al]);
    }
    kalan -= al;
  }
  if (kalan > 0) await inv.dus(c, playerId, itemId, kalan);
}

// Meslek seç: şartlar ve ücret kontrol edilir, ücret beylik kasasına gider
async function sec(pool, playerId, meslek) {
  return tx(pool, async c => {
    const k = await kurallar(c, meslek);
    const { rows: [p] } = await c.query(
      `SELECT id, beylik_id, meslek, guc, zeka, karizma, akce FROM players
        WHERE id=$1 FOR UPDATE`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (p.meslek === meslek) throw new Error(`Zaten ${k.ad}sın`);

    for (const [alan, deger] of Object.entries(k.gerek)) {
      if (Number(p[alan]) < Number(deger))
        throw new Error(`${k.ad} olmak için ${alan} en az ${deger} olmalı (senin: ${p[alan]})`);
    }

    if (meslek === 'doktor') {
      const ek = await doktorKontenjan(c);
      const benDoktor = p.meslek === 'doktor';
      if (!ek.yerVar && !benDoktor)
        throw new Error(`Şu an doktor kontenjanı dolu (${ek.dolu}/${ek.kapasite})`);
    }

    const { rowCount } = await c.query(
      `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [k.ucret, playerId]);
    if (!rowCount)
      throw new Error(`Meslek ücreti ${k.ucret} akçe, kasanda ${p.akce} var`);
    await c.query(`UPDATE beyliks SET hazine = hazine + $1 WHERE id=$2`,
      [k.ucret, p.beylik_id]);
    await c.query(
      `UPDATE players SET meslek=$2, meslek_at=now() WHERE id=$1`, [playerId, meslek]);

    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'Meslek seçildi',
      mesaj: `${k.ad} oldun. Ödenen: ${k.ucret} akçe` });
    return { meslek, ad: k.ad, odenen: k.ucret };
  });
}

// Üretim başlat: malzeme düşer, iş süresi başlar
// Üretim: kaç adet istenirse o kadar malzeme düşer.
// Süre = temel süre + her ek adet için 10 dakika.
// Örn. temel 30 dk ise 4 adet = 30 + 10x3 = 60 dk.
async function uret(pool, playerId, urunId, adet = 1) {
  adet = Number(adet);
  if (!Number.isInteger(adet) || adet < 1)
    throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const { rows: [p] } = await c.query(
      `SELECT id, meslek, busy_until, busy_reason FROM players WHERE id=$1 FOR UPDATE`,
      [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (!p.meslek) throw new Error('Önce bir meslek seçmelisin');
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün');

    const { rows: [t] } = await c.query(
      `SELECT * FROM uretim_tarifleri WHERE meslek=$1 AND urun_id=$2`,
      [p.meslek, urunId]);
    if (!t) throw new Error('Bu ürünü mesleğinle üretemezsin');

    const { rows: [mevcut] } = await c.query(
      `SELECT 1 FROM calismalar WHERE player_id=$1 AND bitti=FALSE`, [playerId]);
    if (mevcut) throw new Error('Bitmemiş bir işin var');

    const malzeme = malzemeDuzelt(t.malzeme);
    // Eldeki malzeme bu adede yetiyor mu?
    for (const [malz, gerek] of Object.entries(malzeme)) {
      const elde = await malzemeMiktar(c, playerId, malz);
      const gerekli = Number(gerek) * adet;
      if (elde < gerekli)
        throw new Error(`Malzeme eksik: ${malz} (gereken ${gerekli}, elde ${elde})`);
    }
    for (const [malz, gerek] of Object.entries(malzeme)) {
      await malzemeDus(c, playerId, malz, Number(gerek) * adet);
    }

    // Temel uretim suresi artik DAKIKA ayarindan okunur
    const temelDk = await sureler.dk(c, 'uretim_temel_dk', 60);
    const ekDk = sayi(duz(await ayar(c, 'uretim_ek_dk', 10)));
    const { rows: [adm] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [playerId]);
    // Temel süre iş günü cinsinden; her ek adet için ekDk dakika eklenir
    const temelMs = temelDk * 60 * 1000;
    const ekMs = (adet - 1) * ekDk * 60 * 1000;
    const adminSn = sayi(duz(await ayar(c, 'admin_is_sn', 3))) || 3;
    const sureMs = adm && adm.admin ? adminSn * 1000 : temelMs + ekMs;
    const bitis = new Date(Date.now() + sureMs);
    const toplamDk = Math.round((temelMs + ekMs) / 60000);

    const { rows: [cal] } = await c.query(
      `INSERT INTO calismalar (player_id, tip, urun_id, arac_id, ucret, bitis)
       VALUES ($1,$2,$3,NULL,0,$4) RETURNING id, bitis`,
      [playerId, 'uretim:' + urunId + ':' + adet, urunId, bitis]);
    await c.query(
      `UPDATE players SET busy_until=$2, busy_reason=$3 WHERE id=$1`,
      [playerId, bitis, `Üretim: ${urunId} ×${adet}`]);
    return { calismaId: cal.id, urunId, adet, sure_gun: t.sure_gun,
      ek_dk: ekDk, toplam_dk: toplamDk, bitis };
  });
}

// Üretimi bitir: ürün envantere girer
async function bitir(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [cal] } = await c.query(
      `SELECT * FROM calismalar WHERE player_id=$1 AND tip LIKE 'uretim:%' AND bitti=FALSE
        ORDER BY bitis LIMIT 1 FOR UPDATE`, [playerId]);
    if (!cal) throw new Error('Süren üretim yok');

    const { rows: [adm] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [playerId]);
    if (!(adm && adm.admin) && new Date(cal.bitis) > new Date())
      throw new Error('Üretim henüz bitmedi');

    const parca = String(cal.tip).split(':');
    const adet = Math.max(1, Number(parca[2] || 1));
    await inv.ekle(c, playerId, cal.urun_id, adet);
    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [playerId]);

    const { rows: [it] } = await c.query(`SELECT ad, simge FROM items WHERE id=$1`, [cal.urun_id]);
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'Üretim bitti',
      mesaj: `${it ? it.simge + ' ' + it.ad : cal.urun_id} envanterine girdi` });
    return { urunId: cal.urun_id, ad: it ? it.ad : cal.urun_id };
  });
}

module.exports = { durum, sec, uret, bitir, MESLEKLER, kurallar, doktorKontenjan };
