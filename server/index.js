// BEYLİKLER ÇAĞI - Ana sunucu: beylikler, doğa, seyahat, envanter, işler, pazar
const express = require('express');
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const inv = require('./inventory');
const isler = require('./isler');
const doga = require('./doga');
const pazar = require('./pazar');
const seyahat = require('./seyahat');
const harita = require('./harita');
const karakter = require('./karakter');
const tarim = require('./tarim');
const agil = require('./agil');
const merkez = require('./merkez');
const isci = require('./isci');
const notlar = require('./notlar');
const bildirim = require('./bildirim');
const depo = require('./depo');
const envanterIslem = require('./envanter_islem');
const beylik = require('./beylik');
const tick = require('./tick');
const secim = require('./secim');
const otomatik = require('./otomatik');
const admin = require('./admin');
const sureler = require('./sureler');
const kayitlar = require('./kayitlar');
const onay = require('./onay');
const hukuk = require('./hukuk');
const meslek = require('./meslek');
const giysi = require('./giysi');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
app.use(express.json());

const ACIK = new Set(['/api/kayit', '/api/giris', '/api/beylikler', '/api/urunler', '/api/ayarlar']);
app.use((req, res, next) => {
  if (!req.path.startsWith('/api') || ACIK.has(req.path)) return next();
  return auth.requireAuth(req, res, next);
});

const wrap = fn => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) {
    console.error('HATA:', e.message);
    res.status(400).json({ hata: e.message });
  }
};
const uid = r => r.user.id;

// --- BEYLİKLER --------------------------------------------------------------
app.get('/api/beylikler', wrap(async () => {
  // Her sorgu korumali: biri hata verse bile liste doner, kayit ekrani acilir.
  const { rows: beylikler } = await pool.query(
    `SELECT id, ad, aciklama, kiyi, orman, sayginlik, hazine, renk, konum_x, konum_y
       FROM beyliks ORDER BY id`);

  for (const b of beylikler) {
    let kaynaklar = [];
    try {
      const r = await pool.query(
        `SELECT k.tip, k.urun_id, k.verim, k.tukendi, i.ad, i.simge, i.kategori
           FROM kaynaklar k JOIN items i ON i.id = k.urun_id
          WHERE k.beylik_id=$1 ORDER BY k.tip, i.ad`, [b.id]);
      kaynaklar = r.rows;
    } catch (e) { kaynaklar = []; }

    let oyuncuSayisi = 0;
    try {
      const r = await pool.query(
        `SELECT COUNT(*) AS n FROM players WHERE beylik_id=$1`, [b.id]);
      oyuncuSayisi = Number(r.rows[0].n);
    } catch (e) { oyuncuSayisi = 0; }

    b.dogal_kaynaklar = kaynaklar;
    b.kaynaklar = kaynaklar;
    b.oyuncu_sayisi = oyuncuSayisi;
    b.ozellikler = {
      deniz: !!b.kiyi, orman: !!b.orman,
      madenler: kaynaklar.filter(k => k.tip === 'maden').map(k => k.urun_id)
    };
  }
  return { beylikler, oyun: 'Beylikler Çağı' };
}));

app.get('/api/urunler', wrap(async () => ({
  urunler: (await pool.query(
    `SELECT id, ad, simge, kategori, agirlik FROM items ORDER BY kategori, ad`)).rows
})));

app.get('/api/ayarlar', wrap(async () => ({
  ayarlar: (await pool.query(`SELECT key, value, note FROM game_config ORDER BY key`)).rows
})));

// --- GİRİŞ / KAYIT ----------------------------------------------------------
app.post('/api/kayit', wrap(async r => {
  const { username, password, beylikId, cinsiyet } = r.body;
  return auth.register(pool, String(username || ''), String(password || ''),
    Number(beylikId), String(cinsiyet || 'erkek'));
}));
app.post('/api/giris', wrap(async r => {
  const { username, password } = r.body;
  return auth.login(pool, String(username || ''), String(password || ''));
}));

app.get('/api/ben', wrap(async r => {
  const { rows: [p] } = await pool.query(
    `SELECT p.id, p.username, p.akce, p.guc, p.zeka, p.karizma, p.admin,
            p.busy_reason, p.busy_until, p.seyahat_bitis,
            kb.id AS beylik_id, kb.ad AS beylik, kb.kiyi, kb.orman, kb.sayginlik, kb.hazine,
            sb.id AS bulundugu_id, sb.ad AS bulundugu, sb.kiyi AS bulundugu_kiyi,
            sb.orman AS bulundugu_orman
       FROM players p
       JOIN beyliks kb ON kb.id = p.beylik_id
       LEFT JOIN beyliks sb ON sb.id = COALESCE(p.bulundugu_beylik, p.beylik_id)
      WHERE p.id=$1`, [uid(r)]);
  if (!p) throw new Error('Oyuncu bulunamadı');
  return { player: p };
}));

// --- KARAKTER: karın, yemek, özellikler -------------------------------------
app.get('/api/karakter', wrap(async r => karakter.durum(pool, uid(r))));
app.post('/api/karakter/ye', wrap(async r =>
  karakter.ye(pool, uid(r), String(r.body.itemId || ''))));
// Gün sonu: açlık cezası elle çalıştırılabilir (test için)
app.post('/api/karakter/gunsonu', wrap(async () => karakter.gunSonu(pool)));

// --- ENVANTER ---------------------------------------------------------------
// Envanter: yalnızca elinde olan ürünler, her birinin yapabilecekleri ile
app.get('/api/envanter', wrap(async r => envanterIslem.liste(pool, uid(r))));

// Ürün işlemleri: sat (1-20 akçe), eve bırak
app.post('/api/envanter/sat', wrap(async r => {
  const { itemId, fiyat, adet } = r.body;
  return envanterIslem.sat(pool, uid(r), String(itemId || ''), fiyat, adet);
}));
app.post('/api/envanter/eve', wrap(async r => {
  const { itemId, adet } = r.body;
  return envanterIslem.eveBirak(pool, uid(r), String(itemId || ''), adet);
}));

// Çadır ve depo
app.get('/api/depo', wrap(async r => depo.durum(pool, uid(r))));
app.post('/api/depo/cadir', wrap(async r => depo.cadirKur(pool, uid(r))));
app.post('/api/depo/al', wrap(async r => {
  const { itemId, adet } = r.body;
  return depo.depodanAl(pool, uid(r), String(itemId || ''), adet);
}));

// --- HARİTA VE SEYAHAT ------------------------------------------------------
app.get('/api/harita', wrap(async r => harita.harita(pool, uid(r))));
app.get('/api/seyahat', wrap(async r => seyahat.durum(pool, uid(r))));
app.post('/api/seyahat/git', wrap(async r => seyahat.git(pool, uid(r), Number(r.body.beylikId))));
app.post('/api/seyahat/varis', wrap(async r => seyahat.varis(pool, uid(r))));
app.post('/api/seyahat/don', wrap(async r => seyahat.don(pool, uid(r))));
// Yolculuk: sohbet ve haydutluk
app.get('/api/yol/sohbet', wrap(async r => seyahat.sohbet(pool, uid(r))));
app.post('/api/yol/sohbet/yaz', wrap(async r =>
  seyahat.sohbetYaz(pool, uid(r), String((r.body && r.body.mesaj) || ''))));
app.post('/api/yol/haydut', wrap(async r =>
  seyahat.haydutluk(pool, uid(r), Number(r.body && r.body.hedef))));

// --- DOĞA: bulunduğun beyliğin işleri ---------------------------------------
app.get('/api/doga', wrap(async r => doga.durum(pool, uid(r))));
app.post('/api/doga/basla', wrap(async r =>
  doga.basla(pool, uid(r), String(r.body.tip || ''), r.body.urunId)));
app.post('/api/doga/topla', wrap(async r => doga.topla(pool, uid(r), Number(r.body.calismaId))));

// Doğa işi ücretini beylik adına değiştir (1 - 50 akçe arası)
app.post('/api/doga/ucret', wrap(async r => {
  const ucret = Number(r.body.ucret);
  const c = await pool.connect();
  try {
    const ust = await doga.ucretSiniri(c);
    if (!Number.isInteger(ucret) || ucret < 1 || ucret > ust)
      throw new Error(`Ücret 1-${ust} akçe arasında olmalı`);
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [uid(r)]);
    await c.query(`UPDATE beyliks SET doga_ucret=$1 WHERE id=$2`, [ucret, p.beylik_id]);
    return { doga_ucret: ucret, ust_sinir: ust };
  } finally { c.release(); }
}));

// --- TARLA ------------------------------------------------------------------
app.get('/api/tarim', wrap(async r => tarim.durum(pool, uid(r))));
app.post('/api/tarim/al', wrap(async r => tarim.tarlaAl(pool, uid(r))));
app.post('/api/tarim/ek', wrap(async r =>
  tarim.ek(pool, uid(r), Number(r.body.tarlaId), String(r.body.urun || ''))));
app.post('/api/tarim/topla', wrap(async r =>
  tarim.topla(pool, uid(r), Number(r.body.tarlaId))));

// --- AĞIL -------------------------------------------------------------------
app.get('/api/agil', wrap(async r => agil.durum(pool, uid(r))));
// tur: 'agil' ya da 'kumes' — ayri alinir
app.post('/api/agil/al', wrap(async r =>
  agil.agilAl(pool, uid(r), String((r.body && r.body.tur) || 'agil'))));
app.post('/api/agil/hayvan', wrap(async r =>
  agil.hayvanAl(pool, uid(r), String(r.body.tur || ''))));
// Süreli ağıl işleri: yumurta (10 dk), süt / kırpma / kesim (30 dk)
// Hayvan çeşidini değiştir (ağıl boşken, 50 akçe)
app.post('/api/agil/cesit', wrap(async r => agil.cesitDegistir(pool, uid(r))));
// Ağılı yık: yalnızca hiç hayvan yokken; sonra yeni ağıl kurulabilir
app.post('/api/agil/yik', wrap(async r => agil.agilYik(pool, uid(r))));
app.post('/api/agil/is', wrap(async r =>
  agil.isBaslat(pool, uid(r), String(r.body.tip || ''), String(r.body.tur || ''))));
app.post('/api/agil/bitir', wrap(async r => agil.isBitir(pool, uid(r))));

// --- BEYLİK MERKEZİ ---------------------------------------------------------
// --- BEYLİK YÖNETİMİ: vergi, saygınlık, taht ---
app.get('/api/beylik2', wrap(async r => {
  const c = await pool.connect();
  try {
    const v = await beylik.durum(pool, uid(r));
    // Divan listesi: offices tablosu yoksa boş döner, hata vermez
    let divan = [];
    try {
      const { rows } = await c.query(
        `SELECT o.gorev, p.username FROM offices o JOIN players p ON p.id=o.player_id
          WHERE o.beylik_id=$1 AND o.aktif=TRUE ORDER BY o.id`, [v.beylik.id]);
      divan = rows;
    } catch (e) {
      if (e.code !== '42P01') throw e;   // tablo yok dışındaki hatalar yükselir
    }
    return { ...v, divan };
  } finally { c.release(); }
}));
app.post('/api/beylik2/vergi', wrap(async r =>
  beylik.vergiAyarla(pool, uid(r), r.body.oran)));
app.post('/api/beylik2/taht', wrap(async r => beylik.tahtaOtur(pool, uid(r))));
app.post('/api/beylik2/istifa', wrap(async r => beylik.istifa(pool, uid(r))));
app.post('/api/beylik2/durum', wrap(async r =>
  beylik.durumAyarla(pool, uid(r), String(r.body.alan || ''), r.body.deger)));
// Gün sonunu elle çalıştır (test için)
// Merkez agili: yalnizca Bey ve Defterdar gorur
app.get('/api/beylik2/merkezagil', wrap(async r => beylik.merkezAgil(pool, uid(r))));
app.post('/api/beylik2/merkezagil/al', wrap(async r =>
  beylik.merkezAgilAl(pool, uid(r), String(r.body.tur || ''), Number(r.body.adet || 1))));
app.post('/api/beylik2/gunsonu', wrap(async () => beylik.gunSonu(pool)));

// --- MESLEK VE ATOLYE -------------------------------------------------------
app.get('/api/meslek', wrap(async r => meslek.durum(pool, uid(r))));
app.post('/api/meslek/sec', wrap(async r =>
  meslek.sec(pool, uid(r), String((r.body && r.body.meslek) || ''))));
app.post('/api/meslek/uret', wrap(async r =>
  meslek.uret(pool, uid(r), String((r.body && r.body.urunId) || ''),
    Number((r.body && r.body.adet) || 1))));
app.post('/api/meslek/bitir', wrap(async r => meslek.bitir(pool, uid(r))));

// Atölyeyi yık: meslek silinir, oyuncu yeniden meslek seçebilir.
app.post('/api/atolye/yik', wrap(async r => {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query(
      `UPDATE players SET meslek = NULL, meslek_at = NULL
        WHERE id = $1
        RETURNING meslek`, [uid(r)]);
    await c.query('COMMIT');
    return { yikildi: true, meslek: rows[0] ? rows[0].meslek : null };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}));

// --- GİYSİ VE TAKI ----------------------------------------------------------
app.get('/api/giysi', wrap(async r => giysi.durum(pool, uid(r))));
app.post('/api/giysi/giy', wrap(async r =>
  giysi.giy(pool, uid(r), String((r.body && r.body.itemId) || ''))));
app.post('/api/giysi/cikar', wrap(async r =>
  giysi.cikar(pool, uid(r), String((r.body && r.body.itemId) || ''))));
app.post('/api/giysi/cinsiyet', wrap(async r =>
  giysi.cinsiyetSec(pool, uid(r), String((r.body && r.body.cinsiyet) || ''))));

// --- ONAY: divan görev yetkileri ve bey onayı -------------------------------
app.get('/api/onay', wrap(async r => onay.bekleyenler(pool, uid(r))));
app.post('/api/onay/istek', wrap(async r =>
  onay.istek(pool, uid(r), String((r.body && r.body.islem) || ''), (r.body && r.body.veri) || {})));
app.post('/api/onay/karar', wrap(async r =>
  onay.karar(pool, uid(r), Number(r.body && r.body.onayId),
    r.body && r.body.kabul === true, (r.body && r.body.not) || '')));
// Onay yazışması: görevli ve bey aynı konuşmayı görür
app.post('/api/onay/mesaj', wrap(async r =>
  onay.mesajYaz(pool, uid(r), Number(r.body && r.body.onayId),
    (r.body && r.body.not) || '')));
// Beyin divan yönetimi: görev atama, kaldırma ve divan listesi (yalnızca bey)
app.get('/api/divan', wrap(async r => onay.divanListesi(pool, uid(r))));

// --- KADILIK: davalar, cezalar ve zindan ------------------------------------
// Davalari ve sonuclarini HERKES gorebilir.
// --- ARKADAŞLIK --------------------------------------------------------------
const arkadas = require('./arkadas');
app.get('/api/arkadas', wrap(async r => arkadas.listele(pool, uid(r))));
app.get('/api/mesaj', wrap(async r =>
  arkadas.mektuplar(pool, uid(r), r.query.hedefId)));
app.post('/api/mesaj', wrap(async r =>
  arkadas.mektupGonder(pool, uid(r), r.body && r.body.hedefId, r.body && r.body.metin)));
app.post('/api/arkadas/ekle', wrap(async r =>
  arkadas.ekle(pool, uid(r), Number(r.body && r.body.hedefId))));
app.post('/api/arkadas/cikar', wrap(async r =>
  arkadas.cikar(pool, uid(r), Number(r.body && r.body.hedefId))));

// --- HAN SOHBETİ -------------------------------------------------------------
const han = require('./han');
app.get('/api/han', wrap(async r => han.durum(pool, uid(r))));
app.post('/api/han/yaz', wrap(async r =>
  han.yaz(pool, uid(r), String((r.body && r.body.metin) || ''))));

app.get('/api/dava', wrap(async r => hukuk.liste(pool, uid(r))));
// Sikayet: bir oyuncu digerinden davaci olur (sohbetten ya da panelden)
// Han mesajından şikâyet: kadıya ve divana raporlanır
app.post('/api/dava/mesaj', wrap(async r =>
  hukuk.mesajdanSikayet(pool, uid(r),
    Number(r.body && r.body.mesajId),
    String((r.body && r.body.konu) || ''),
    String((r.body && r.body.aciklama) || ''))));
app.post('/api/dava/ac', wrap(async r =>
  hukuk.sikayet(pool, uid(r), Number(r.body && r.body.sanik),
    (r.body && r.body.konu) || '', (r.body && r.body.aciklama) || '')));
// Karar: yalnizca kadi verir; ANINDA uygulanir
app.post('/api/dava/karar', wrap(async r =>
  hukuk.karar(pool, uid(r), Number(r.body && r.body.davaId),
    (r.body && r.body.cezaTur) || '', r.body && r.body.cezaDeger,
    (r.body && r.body.karar) || '')));
app.post('/api/divan/gorev', wrap(async r =>
  onay.gorevAta(pool, uid(r), Number(r.body && r.body.hedef),
    (r.body && r.body.gorev) || '')));

// --- ADMIN PANELI -----------------------------------------------------------
app.get('/api/admin', wrap(async r => admin.durum(pool, uid(r))));
// Kayıt temizliği: hangi türden kaç kayıt var, ve temizle (yalnızca yönetici)
app.get('/api/kayitlar', wrap(async r => {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [uid(r)]);
    if (!p || !p.admin) throw new Error('Bu işlem yalnızca yöneticiye açık');
  } finally { c.release(); }
  return kayitlar.durum(pool);
}));

app.post('/api/admin/sifirla', wrap(async r => {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [uid(r)]);
    if (!p || !p.admin) throw new Error('Bu işlem yalnızca yöneticiye açık');
  } finally { c.release(); }
  return kayitlar.sifirla(pool);
}));

app.post('/api/kayitlar/temizle', wrap(async r => {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [uid(r)]);
    if (!p || !p.admin) throw new Error('Bu işlem yalnızca yöneticiye açık');
  } finally { c.release(); }
  const { tur, yontem } = (r.body || {});
  if (!tur) throw new Error('Temizlenecek kayıt türü seçilmedi');
  return kayitlar.temizle(pool, uid(r), tur, yontem || 'sil');
}));

// Süre ayarları: oku ve kaydet (yalnızca yönetici)
app.get('/api/sureler', wrap(async r => {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [uid(r)]);
    if (!p || !p.admin) throw new Error('Bu işlem yalnızca yöneticiye açık');
  } finally { c.release(); }
  return sureler.liste(pool);
}));

app.post('/api/sureler', wrap(async r => {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [uid(r)]);
    if (!p || !p.admin) throw new Error('Bu işlem yalnızca yöneticiye açık');
  } finally { c.release(); }

  const gelen = (r.body && r.body.sureler) || {};
  const gecerli = new Set(sureler.SURELER.map(x => x.key));
  const yazilan = [];
  const cl = await pool.connect();
  try {
    await cl.query('BEGIN');
    for (const [key, deger] of Object.entries(gelen)) {
      if (!gecerli.has(key)) continue;
      const n = Number(deger);
      if (!Number.isFinite(n) || n < 0) continue;
      await cl.query(
        `INSERT INTO game_config (key, value) VALUES ($1, $2::jsonb)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [key, JSON.stringify(Math.round(n))]);
      yazilan.push(key);
    }
    await cl.query('COMMIT');
  } catch (e) {
    await cl.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { cl.release(); }
  return { kaydedilen: yazilan.length, anahtarlar: yazilan };
}));
app.post('/api/admin/ayar', wrap(async r =>
  admin.ayarKur(pool, uid(r), String((r.body && r.body.key) || ''), r.body && r.body.deger)));
app.post('/api/admin/oyuncu', wrap(async r =>
  admin.oyuncuDuzenle(pool, uid(r), Number(r.body.hedef), r.body.alanlar || {})));
app.post('/api/admin/beylik', wrap(async r =>
  admin.beylikDuzenle(pool, uid(r), Number(r.body.hedef), r.body.alanlar || {})));
app.post('/api/admin/duyuru', wrap(async r => admin.duyuru(pool, uid(r), r.body || {})));
app.post('/api/admin/secim', wrap(async r =>
  admin.secimIslem(pool, uid(r), Number(r.body.secimId), String(r.body.islem || ''))));
app.post('/api/admin/gunsonu', wrap(async r => admin.gunSonu(pool, uid(r))));
// Üretim tarifleri: malzeme, süre ve gereksinimler panelden ayarlanır
app.post('/api/admin/tarif', wrap(async r => admin.tarifKaydet(pool, uid(r), r.body || {})));
app.post('/api/admin/tarif/sil', wrap(async r =>
  admin.tarifSil(pool, uid(r), Number(r.body && r.body.tarifId))));
// Savaş eşyası katkısı: saldırı ve savunma değerleri
app.post('/api/admin/silah', wrap(async r =>
  admin.silahKaydet(pool, uid(r), r.body || {})));
app.post('/api/admin/silah/ekle', wrap(async r =>
  admin.silahEkle(pool, uid(r), String((r.body && r.body.itemId) || ''))));
// Divan görevi verme: admin istediği oyuncuya atar
// Maden rezervleri: listele, tek madene yaz, hepsini doldur
app.get('/api/admin/maden', wrap(async r => admin.madenListe(pool, uid(r))));
app.post('/api/admin/maden/rezerv', wrap(async r =>
  admin.madenRezerv(pool, uid(r), Number(r.body && r.body.kaynak),
    r.body && r.body.deger)));
app.post('/api/admin/maden/doldur', wrap(async r => admin.madenDoldur(pool, uid(r))));
// Ürün fiyat sınırları: en alt ve en üst fiyat, ürün başına
app.get('/api/admin/fiyat', wrap(async r => admin.fiyatListe(pool, uid(r))));
app.post('/api/admin/fiyat/kaydet', wrap(async r =>
  admin.fiyatKaydet(pool, uid(r), String((r.body && r.body.itemId) || ''),
    r.body && r.body.minFiyat, r.body && r.body.maxFiyat)));
// Ürün kataloğu: hediye penceresi listeyi buradan tazeler
app.get('/api/admin/katalog', wrap(async r => admin.katalog(pool, uid(r))));
// Hediye: hedef oyuncu, ürün ve adet admin panelinden seçilir
app.post('/api/admin/hediye', wrap(async r =>
  admin.hediyeVer(pool, uid(r),
    Number(r.body && r.body.hedef),
    (r.body && r.body.urunId) || null,
    Number(r.body && r.body.adet) || 1)));
// Bir oyuncunun envanterini boşalt (yönetici testi)
app.post('/api/admin/envanter-sifirla', wrap(async r =>
  admin.envanterSifirla(pool, uid(r), Number(r.body && r.body.hedef))));
app.post('/api/admin/gorev', wrap(async r =>
  admin.gorevVer(pool, uid(r), Number(r.body && r.body.hedef),
    String((r.body && r.body.gorev) || ''))));

// --- SECIM: adaylik, oy, divan ----------------------------------------------
app.get('/api/secim', wrap(async r => secim.durum(pool, uid(r))));
app.post('/api/secim/grup', wrap(async r =>
  secim.grupKur(pool, uid(r), String((r.body && r.body.ad) || ''))));
app.post('/api/secim/katil', wrap(async r =>
  secim.grubaKatil(pool, uid(r), Number(r.body.grupId), String((r.body && r.body.gorev) || ''))));
app.post('/api/secim/oy', wrap(async r =>
  secim.oyVer(pool, uid(r), Number(r.body.grupId))));
app.post('/api/secim/oylama', wrap(async r => secim.oylamayaGec(pool, uid(r))));
app.post('/api/secim/bey', wrap(async r => secim.dogrudanBey(pool, uid(r))));

app.get('/api/merkez', wrap(async r => merkez.durum(pool, uid(r))));
app.post('/api/merkez/fiyat', wrap(async r =>
  merkez.fiyatAyarla(pool, uid(r), String(r.body.alan || ''), r.body.deger)));
app.post('/api/merkez/hayvan', wrap(async r =>
  agil.merkezdenAl(pool, uid(r), String(r.body.tur || ''))));
app.post('/api/merkez/adet', wrap(async r =>
  merkez.adetAyarla(pool, uid(r), String(r.body.alan || ''), r.body.deger)));

// --- BEYLİK İŞ İLANLARI -----------------------------------------------------
app.get('/api/ilanlar', wrap(async r => isler.ilanlar(pool, uid(r))));
app.post('/api/ilanlar/ac', wrap(async r => isler.ilanAc(pool, uid(r), r.body || {})));
app.post('/api/ilanlar/gir', wrap(async r => isler.iseGir(pool, uid(r), Number(r.body.ilanId))));
app.post('/api/ilanlar/bitir', wrap(async r => isler.bitir(pool, uid(r), Number(r.body.calismaId))));
// İlanı kaldır: veren kişi ya da yönetici. Tümünü kaldır: yalnızca yönetici.
app.post('/api/ilanlar/kaldir', wrap(async r =>
  isler.ilanKaldir(pool, uid(r), Number(r.body.ilanId))));
app.post('/api/ilanlar/sifirla', wrap(async r => isler.ilanlariSifirla(pool, uid(r))));

// Tarla/ağıl için işçi ilanı: aç, işe gir, bitir (ücret en fazla 50 akçe)
app.post('/api/isci/ilan', wrap(async r => isci.tarlaAgilIlanAc(pool, uid(r), r.body || {})));
app.post('/api/isci/gir', wrap(async r =>
  isci.tarlaAgilIseGir(pool, uid(r), Number(r.body.ilanId))));
app.post('/api/isci/bitir', wrap(async r =>
  isci.tarlaAgilBitir(pool, uid(r), Number(r.body.calismaId))));

// Gün sonu notları: eksik malzeme nedeniyle yapılamayan işler
app.get('/api/notlar', wrap(async r => {
  const c = await pool.connect();
  try { return { notlar: await notlar.listele(c, uid(r)) }; }
  finally { c.release(); }
}));

// --- BİLDİRİMLER ------------------------------------------------------------
app.get('/api/bildirimler', wrap(async r => bildirim.listele(pool, uid(r))));
app.post('/api/bildirimler/okundu', wrap(async r => bildirim.okundu(pool, uid(r))));
// Beylik bildirisi / duyuru gönder
app.post('/api/bildirimler/duyuru', wrap(async r => {
  const { baslik, mesaj, tur } = r.body;
  return bildirim.duyuru(pool, uid(r), baslik, mesaj, tur === 'admin' ? 'admin' : 'beylik');
}));

// --- PAZAR ------------------------------------------------------------------
app.get('/api/pazar', wrap(async r => pazar.liste(pool, uid(r))));
app.post('/api/pazar/beylik-sat', wrap(async r => {
  const { itemId, fiyat, adet } = r.body;
  return pazar.beylikSat(pool, uid(r), String(itemId || ''), fiyat, adet);
}));
app.post('/api/pazar/oyuncu-sat', wrap(async r => {
  const { itemId, fiyat, adet } = r.body;
  return pazar.oyuncuSat(pool, uid(r), String(itemId || ''), fiyat, adet);
}));
app.post('/api/pazar/al', wrap(async r => {
  const { itemId, fiyat, adet } = r.body;
  return pazar.al(pool, uid(r), String(itemId || ''), fiyat, adet,
    String((r.body && r.body.kaynak) || 'kendi'));
}));
app.post('/api/pazar/geri', wrap(async r => pazar.geriCek(pool, uid(r), Number(r.body.ilanId))));

// Arayüzü sun
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
app.get(/^\/(?!api).*/, (_req, res) =>
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// --- VERİTABANI -------------------------------------------------------------
async function kur() {
  if (!process.env.DATABASE_URL) {
    console.error('HATA: DATABASE_URL tanımlı değil. Railway > sunucu > Variables ekranında ekleyin.');
    process.exit(1);
  }
  const { rows } = await pool.query(`SELECT to_regclass('public.beyliks') AS t`);
  if (rows[0].t) {
    console.log('Veritabanı kurulu.');
  } else {
    await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      dosya TEXT PRIMARY KEY, uygulandi TIMESTAMPTZ NOT NULL DEFAULT now())`);
    for (const f of ['schema.sql', 'seed.sql']) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', f), 'utf8'));
      await pool.query(`INSERT INTO schema_migrations (dosya) VALUES ($1)
                        ON CONFLICT (dosya) DO NOTHING`, [f]);
      console.log(f + ' çalıştırıldı.');
    }
  }
  // Her şema dosyası YALNIZCA BİR KEZ uygulanır. Kayıt schema_migrations
  // tablosunda tutulur; böylece sunucu yeniden başladığında oyuncuların
  // üretimleri, işleri ve envanteri bozulmaz.
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    dosya TEXT PRIMARY KEY, uygulandi TIMESTAMPTZ NOT NULL DEFAULT now())`);

  // Eldeki dosyaları sırayla dene; kayıtlı olanı atla
  const dosyalar = fs.readdirSync(path.join(__dirname, '..', 'db'))
    .filter(f => /^schema(_v\d+)?\.sql$/.test(f))
    .sort((a, b) => {
      const n = x => (x.match(/^schema_v(\d+)\.sql$/) ? Number(x.match(/^schema_v(\d+)\.sql$/)[1]) : 1);
      return n(a) - n(b);
    });

  const { rows: kayitli } = await pool.query(`SELECT dosya FROM schema_migrations`);
  const uygulanmis = new Set(kayitli.map(r => r.dosya));

  for (const f of dosyalar) {
    if (uygulanmis.has(f)) continue;
    try {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', f), 'utf8'));
      await pool.query(`INSERT INTO schema_migrations (dosya) VALUES ($1)
                        ON CONFLICT (dosya) DO NOTHING`, [f]);
      console.log(f + ' uygulandı.');
    } catch (e) {
      // Hata olsa da sunucu açılsın; dosya kaydedilmez, sonraki açılışta tekrar denenir
      console.error('UYARI: ' + f + ' uygulanamadı: ' + e.message);
    }
  }
  const atlanan = dosyalar.length - (dosyalar.length - uygulanmis.size);
  if (uygulanmis.size) console.log(`Şema kaydı: ${uygulanmis.size} dosya daha önce uygulanmış, atlandı.`);

  const { rows: sayi } = await pool.query(`SELECT COUNT(*) AS n FROM beyliks`);
  if (Number(sayi[0].n) < 3) {
    await pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'seed.sql'), 'utf8'));
    console.log('Eksik beylikler tamamlandı.');
  }
  const { rows: son } = await pool.query(
    `SELECT ad, kiyi, orman, hazine FROM beyliks ORDER BY id`);
  console.log('Beylikler: ' + son.map(b =>
    `${b.ad} (deniz:${b.kiyi ? 'var' : 'yok'}, orman:${b.orman ? 'var' : 'yok'}, kasa:${b.hazine})`
  ).join(' | '));
  console.log('Seyahat, konaklama ve konutlar hazır.');
}

const PORT = process.env.PORT || 3000;
kur()
  .then(() => {
    app.listen(PORT, () => console.log('Beylikler Çağı :' + PORT));
    tick.baslat(pool)
otomatik.baslat(pool);
  })
  .catch(e => {
    console.error('Veritabanı kurulamadı:', e.message || '(mesaj yok)');
    console.error('Hata kodu:', e.code || '-');
    process.exit(1);
  });
