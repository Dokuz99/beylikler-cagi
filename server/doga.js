// BEYLİKLER ÇAĞI - Doğa işleri: balık, odun, maden
// KURAL: Yalnızca MADEN işinde ürün beyliğin deposuna gider ve çalışana
// akçe ödenir. Balık ve odun oyuncunun envanterinde kalır, ücret yoktur.
// Ücreti beylik belirler; varsayılan 10, üst sınır 50 akçe.
const inv = require('./inventory');
const sureler = require('./sureler');
const bildirim = require('./bildirim');

// Admin oyuncular tüm işleri 1 saniyede yapar; diğerleri normal süreyi bekler.
async function adminMi(c, playerId) {
  const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [playerId]);
  return !!(p && p.admin);
}
// Süre hesabı: admin için 1 saniye, diğerleri için verilen DAKİKA
async function sureHesapla(c, playerId, dk) {
  // Admin tüm işleri 3 saniyede yapar (admin_is_sn)
  if (await adminMi(c, playerId)) {
    const sn = sayi(duz(await ayar(c, 'admin_is_sn', 3))) || 3;
    return sn * 1000;
  }
  return Number(dk) * 60 * 1000;
}

const { tx, ayar, sayi, duz } = inv;

// Oyuncunun bulunduğu beyliğin doğa özellikleri ve ücreti
async function bulunduguYer(c, playerId) {
  const { rows } = await c.query(
    `SELECT p.id, p.busy_until, p.busy_reason, p.seyahat_bitis,
            p.beylik_id, p.bulundugu_beylik,
            b.ad AS bulundugu_ad, b.kiyi, b.orman, b.id AS yer_id,
            b.doga_ucret, b.hazine
       FROM players p
       JOIN beyliks b ON b.id = COALESCE(p.bulundugu_beylik, p.beylik_id)
      WHERE p.id=$1`, [playerId]);
  return rows.length ? rows[0] : null;
}

async function ucretSiniri(c) {
  return sayi(duz(await ayar(c, 'doga_ucret_ust_sinir', 50)));
}

async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const p = await bulunduguYer(c, playerId);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const yolda = p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date();

    const calismalar = await c.query(
      `SELECT id, tip, urun_id, arac_id, bitis, bitti FROM calismalar
        WHERE player_id=$1 AND ilan_id IS NULL AND bitti=FALSE
        ORDER BY basladi DESC LIMIT 1`, [playerId]);
    const { rows: [balta] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id='balta'`, [playerId]);
    const { rows: [kazma] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id='kazma'`, [playerId]);
    const { rows: [olta] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id='olta'`, [playerId]);

    // Maden rezervi oyuncuya SAYI olarak gösterilmez; yalnızca renkli nokta.
    const { rows: madenler } = await c.query(
      `SELECT k.id AS kaynak_id, k.urun_id AS maden, k.verim, k.rezerv, k.rezerv_max,
              i.ad, i.simge
         FROM kaynaklar k JOIN items i ON i.id = k.urun_id
        WHERE k.beylik_id=$1 AND k.tip='maden' ORDER BY i.ad`, [p.yer_id]);

    const esikYesil = sayi(duz(await ayar(c, 'maden_rezerv_yesil', 60)));
    const esikSari = sayi(duz(await ayar(c, 'maden_rezerv_sari', 25)));
    for (const m of madenler) {
      const rez = Number(m.rezerv || 0);
      const max = Number(m.rezerv_max || 0) || 1;
      const oran = Math.max(0, Math.min(100, (rez / max) * 100));
      m.oran = oran;
      m.renk = oran >= esikYesil ? 'yesil' : oran >= esikSari ? 'sari' : 'kirmizi';
      m.tukendi = rez <= 0;
      delete m.rezerv; delete m.rezerv_max;   // sayı oyuncuya gitmez
    }

    // Balık rezervi: sayı gösterilmez, yalnızca renkli nokta
    const bEsikYesil = sayi(duz(await ayar(c, 'balik_rezerv_yesil', 60)));
    const bEsikSari = sayi(duz(await ayar(c, 'balik_rezerv_sari', 25)));
    const { rows: [balikKaynak] } = await c.query(
      `SELECT id, rezerv, rezerv_max FROM kaynaklar
        WHERE beylik_id=$1 AND tip='balik' LIMIT 1`, [p.yer_id])
      .catch(e => { if (e.code === '42703') return { rows: [] }; throw e; });
    let balikRenk = null, balikTukendi = false;
    if (balikKaynak) {
      const rez = Number(balikKaynak.rezerv || 0);
      const max = Number(balikKaynak.rezerv_max || 0) || 1;
      const oran = Math.max(0, Math.min(100, (rez / max) * 100));
      balikRenk = oran >= bEsikYesil ? 'yesil' : oran >= bEsikSari ? 'sari' : 'kirmizi';
      balikTukendi = rez <= 0;
    }

    // Yonetici icin: maden yenilenme orani ve yetki bilgisi
    const { rows: [yn] } = await c.query(
      `SELECT admin FROM players WHERE id=$1`, [playerId])
      .catch(() => ({ rows: [null] }));
    const yonetici = !!(yn && yn.admin);
    const madenKendineGelme = sayi(duz(await ayar(c, 'maden_kendine_gelme', 2)));

    return {
      beylik: p.bulundugu_ad,
      beylik_id: p.yer_id,
      kendi_beyligim: p.yer_id === p.beylik_id,
      deniz: p.kiyi, orman: p.orman,
      yonetici, madenKendineGelme,
      madenVar: madenler.length > 0,
      doga_ucret: p.doga_ucret,          // beyligin belirledigi ucret
      ucret_ust_sinir: await ucretSiniri(c),
      hazine: p.hazine,
      yolda: yolda ? p.seyahat_bitis : null,
      mesgul: p.busy_until && new Date(p.busy_until) > new Date() ? p.busy_reason : null,
      calisma: calismalar.rows[0] || null,
      balta: balta ? Number(balta.qty) : 0,
      kazma: kazma ? Number(kazma.qty) : 0,
      olta: olta ? Number(olta.qty) : 0,
      kayik: await (async () => {
        const { rows: [k] } = await c.query(
          `SELECT qty FROM inventory WHERE player_id=$1 AND item_id='kayik'`, [playerId])
          .catch(() => ({ rows: [null] }));
        return k ? Number(k.qty) : 0;
      })(),
      madenler,
      balikRenk,
      balikTukendi,
      izin: { balik: p.kiyi, odun: p.orman, maden: madenler.length > 0 }
    };
  } finally { c.release(); }
}

// tip: 'balik' | 'odun'
// Maden çıkarma doğadan KALDIRILDI: madenler yalnızca beyliklerin
// açtığı iş ilanlarıyla çıkarılır (her beylik kendi madeninde).
async function basla(pool, playerId, tip, urunId) {
  if (!['balik', 'odun'].includes(tip))
    throw new Error('Burada yalnızca balık tutulur ya da odun kesilir. '
      + 'Maden çıkarmak için beyliğin iş ilanına başvur.');
  return tx(pool, async c => {
    const p = await bulunduguYer(c, playerId);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date())
      throw new Error('Yoldasın; seyahat bitmeden iş yapamazsın');
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün');

    if (tip === 'balik' && !p.kiyi)
      throw new Error(`Bu beyliğin (${p.bulundugu_ad}) deniz kıyısı yok. Balık yalnızca Karasu Beyliği'nde tutulur.`);
    // Balık rezervi tükendiyse tutulamaz
    if (tip === 'balik') {
      const { rows: [bk] } = await c.query(
        `SELECT rezerv FROM kaynaklar WHERE beylik_id=$1 AND tip='balik' FOR UPDATE`,
        [p.yer_id]).catch(e => { if (e.code === '42703') return { rows: [] }; throw e; });
      if (bk && Number(bk.rezerv || 0) <= 0)
        throw new Error('Denizde balık kalmadı; kendine gelmesini beklemelisin.');
    }
    if (tip === 'odun' && !p.orman)
      throw new Error(`Bu beyliğin (${p.bulundugu_ad}) ormanı yok. Odun yalnızca Yeşilova Beyliği'nde kesilir.`);

    const cikti = tip === 'odun' ? 'odun' : 'balik';

    // Araç: odun için balta, maden için kazma.
    // Balıkta araç zorunluluğu aşağıda ayrıca ele alınır (olta ya da kayık).
    const arac = tip === 'odun' ? 'balta' : tip === 'maden' ? 'kazma' : 'olta';
    if (tip !== 'balik') {
      const { rows: [a] } = await c.query(
        `SELECT qty FROM inventory WHERE player_id=$1 AND item_id=$2`, [playerId, arac]);
      if (!a || Number(a.qty) < 1) {
        const adlar = { balta: 'balta', kazma: 'kazma' };
        throw new Error(`${adlar[arac]} gerekir`);
      }
    }

    // Balık: OLTA ya da KAYIK yeterlidir. Kürek gerekmez.
    // İkisi de varsa oyuncu seçer: 'olta' ya da 'kayik'.
    // Seçim verilmezse olta tercih edilir.
    const { rows: [o] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id='olta'`, [playerId]);
    const { rows: [k] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id='kayik'`, [playerId]);
    const oltaVar = !!(o && Number(o.qty) >= 1);
    const kayikVar = !!(k && Number(k.qty) >= 1);
    let sandal = false;

    if (tip === 'balik') {
      const secim = String(urunId || '').trim().toLowerCase();
      if (!oltaVar && !kayikVar)
        throw new Error('Balık tutmak için olta ya da kayık gerekir');
      // Seçim verilmişse ona uyulur
      if (secim === 'kayik' || secim === 'sandal') {
        if (!kayikVar) throw new Error('Kayığın yok; oltayla tutabilirsin');
        sandal = true;
      } else if (secim === 'olta') {
        if (!oltaVar) throw new Error('Oltan yok; kayıkla tutabilirsin');
        sandal = false;
      } else {
        // Seçim yok: ikisi de varsa olta tercih edilir
        sandal = !oltaVar && kayikVar;
      }
      // sandal false ise olta kullanilacak: oltasi yoksa hata
      if (!sandal && !oltaVar)
        throw new Error('Oltan yok; kayıkla tutabilirsin');
    }

    // ÜCRET: yalnızca maden işinde, beylik kasasından oyuncuya ödenir
    let odeme = 0;
    if (tip === 'maden') {
      odeme = Number(p.doga_ucret) || 10;
      if (odeme < 1) odeme = 10;
      if (Number(p.hazine) < odeme)
        throw new Error(`Beyliğin kasasında ${p.hazine} akçe var; bu iş için ${odeme} akçe gerekiyor`);
      await c.query(`UPDATE beyliks SET hazine = hazine - $1 WHERE id=$2`, [odeme, p.yer_id]);
      await c.query(`UPDATE players SET akce = akce + $1 WHERE id=$2`, [odeme, playerId]);
    }

    const anahtar = tip === 'balik' ? 'balik_dk' : tip === 'odun' ? 'odun_dk' : 'maden_dk';
    const dk = await sureler.dk(c, anahtar, 60);
    const bitis = new Date(Date.now() + await sureHesapla(c, playerId, dk));

    // urun_id items tablosuna bağlıdır. Katalogda yoksa kayıt patlar;
    // önce kontrol edip, gerekirse ürünü katalogda oluştururuz.
    await c.query(
      `INSERT INTO items (id, ad, simge, kategori, agirlik)
       VALUES ($1, $2, '🪵', 'hammadde', 3)
       ON CONFLICT (id) DO NOTHING`,
      [cikti, cikti === 'odun' ? 'Odun' : cikti]).catch(() => {});
    const { rows: [kalem] } = await c.query(`SELECT id FROM items WHERE id=$1`, [cikti]);
    if (!kalem)
      throw new Error(`Çıkacak ürün katalogda tanımlı değil: ${cikti}. `
        + 'Yöneticiye bildir.');

    const { rows: [cal] } = await c.query(
      `INSERT INTO calismalar (player_id, tip, urun_id, arac_id, ucret, bitis)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, bitis`,
      [playerId, tip === 'balik' && sandal ? 'balik_sandal' : tip, cikti, arac, odeme, bitis]);
    const ad = tip === 'odun' ? 'Odun kesme' : tip === 'maden' ? 'Maden çıkarma' : 'Balık tutma';
    await c.query(`UPDATE players SET busy_until=$2, busy_reason=$3 WHERE id=$1`,
      [playerId, bitis, ad]);
    return { calismaId: cal.id, tip, urun: cikti, bitis, yer: p.bulundugu_ad, odeme };
  });
}

// Toplama: maden beyliğe, balık/odun oyuncuya gider
async function topla(pool, playerId, calismaId) {
  return tx(pool, async c => {
    const { rows: [cal] } = await c.query(
      `SELECT * FROM calismalar WHERE id=$1 AND player_id=$2 FOR UPDATE`, [calismaId, playerId]);
    if (!cal) throw new Error('Çalışma bulunamadı');
    if (cal.teslim) throw new Error('Bu iş zaten toplandı');
    if (new Date(cal.bitis) > new Date()) throw new Error('İş süresi henüz dolmadı');

    let anahtar = 'balik_cikti', yedek = 3;
    if (cal.tip === 'odun') { anahtar = 'odun_cikti'; yedek = 5; }
    const { rows: [yer] } = await c.query(
      `SELECT COALESCE(bulundugu_beylik, beylik_id) AS yer FROM players WHERE id=$1`,
      [playerId]);

    let cikti;
    let yan = null, yanAdet = 0, yanAd = null;   // yan ürün (ör. altından gümüş)
    if (cal.tip === 'maden') {
      // Maden: çıkan ürün rezerve göre belirlenir. Bol rezerv çok, tükenen az verir.
      const { rows: [m] } = await c.query(
        `SELECT id, rezerv, rezerv_max, verim, yan_urun, yan_oran FROM kaynaklar
          WHERE beylik_id=$1 AND tip='maden' AND urun_id=$2 FOR UPDATE`,
        [yer.yer, cal.urun_id]);
      const enAz = sayi(duz(await ayar(c, 'maden_verim_min', 3)));
      const enCok = sayi(duz(await ayar(c, 'maden_verim_max', 12)));
      const oran = m ? Math.max(0, Math.min(100, (Number(m.rezerv) / (Number(m.rezerv_max) || 1)) * 100)) : 0;
      // Yeşil %60+: üst bant · Sarı: orta · Kırmızı: alt bant
      const alt = Math.round(enAz + (enCok - enAz) * (oran / 100) * 0.4);
      const ust = Math.round(enAz + (enCok - enAz) * (oran / 100));
      cikti = Math.max(enAz, alt + Math.floor(Math.random() * Math.max(1, ust - alt + 1)));
      if (m) {
        // Rezervden tek işte en çok belirlenen oran kadar çekilir
        const cekimOran = sayi(duz(await ayar(c, 'maden_tukenme_orani', 15)));
        const cekim = Math.min(Number(m.rezerv),
          Math.max(1, Math.round(Number(m.rezerv_max) * cekimOran / 100)));
        await c.query(`UPDATE kaynaklar SET rezerv = GREATEST(0, rezerv - $2),
                              tukendi = (rezerv - $2 <= 0) WHERE id=$1`, [m.id, cekim]);

        // Yan ürün: altın kazılırken 3 işte 1 kez gümüş çıkar
        const yanOran = Number(m.yan_oran || 0)
          || sayi(duz(await ayar(c, 'maden_yan_urun_oran', 3)));
        if (m.yan_urun && yanOran > 0 && Math.floor(Math.random() * yanOran) === 0) {
          yan = m.yan_urun;
          yanAdet = Math.max(1, Math.round(cikti / 3));
          const { rows: [yi] } = await c.query(`SELECT ad FROM items WHERE id=$1`, [yan]);
          yanAd = yi ? yi.ad : yan;
        }
      }
    } else if (cal.tip === 'odun') {
      // Odun isi yalnizca odun verir. Yan urun yoktur.
      cikti = Math.max(1, sayi(duz(await ayar(c, 'odun_cikti', 5))));
    } else if (cal.tip === 'balik_sandal' || cal.tip === 'balik') {
      const sandalli = cal.tip === 'balik_sandal';
      // Sandalla 4-5, oltayla 1-2 balık
      const enAz = sayi(duz(await ayar(c, sandalli ? 'balik_sandal_min' : 'balik_olta_min',
        sandalli ? 4 : 1)));
      const enCok = sayi(duz(await ayar(c, sandalli ? 'balik_sandal_max' : 'balik_olta_max',
        sandalli ? 5 : 2)));
      // Balık rezervi azaldıkça çıkan miktar da düşer
      const { rows: [bk] } = await c.query(
        `SELECT id, rezerv, rezerv_max FROM kaynaklar
          WHERE beylik_id=$1 AND tip='balik' FOR UPDATE`,
        [yer.yer]).catch(e => { if (e.code !== '42703') throw e; return { rows: [] }; });
      let ustSinir = enCok;
      if (bk && Number(bk.rezerv_max || 0) > 0) {
        const oran = Math.max(0, Math.min(100,
          (Number(bk.rezerv) / Number(bk.rezerv_max)) * 100));
        // Yeşil: tam bant · sarı: 3/4 · kırmızı: yarı
        const carpan = oran >= 60 ? 1 : oran >= 25 ? 0.75 : 0.5;
        ustSinir = Math.max(enAz, Math.round(enCok * carpan));
        // Rezervden çek: bir işte en çok belirlenen oran kadar
        const cekimOran = sayi(duz(await ayar(c, 'balik_tukenme_orani', 10)));
        const cekim = Math.min(Number(bk.rezerv),
          Math.max(1, Math.round(Number(bk.rezerv_max) * cekimOran / 100)));
        await c.query(`UPDATE kaynaklar SET rezerv = GREATEST(0, rezerv - $2),
                              tukendi = (rezerv - $2 <= 0) WHERE id=$1`, [bk.id, cekim]);
      }
      cikti = enAz + Math.floor(Math.random() * Math.max(1, ustSinir - enAz + 1));
    }

    let nereye;
    if (cal.tip === 'maden') {
      // Beyliğin deposuna: işin yapıldığı beyliğin envanterine ekle
      await inv.beylikEkle(c, yer.yer, cal.urun_id, cikti);
      if (yan && yanAdet) await inv.beylikEkle(c, yer.yer, yan, yanAdet);
      nereye = 'beylik deposu';
    } else {
      await inv.ekle(c, playerId, cal.urun_id, cikti);   // oyuncuda kalır
      nereye = 'envanterin';
    }

    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [playerId]);

    // İş bitince sonucu bildirim olarak gönder: bildirim sekmesinden görünür.
    { const tipAd = cal.tip === 'odun' ? 'Odun kesme'
                 : cal.tip === 'maden' ? 'Maden çıkarma' : 'Balık tutma';
      const { rows: [kal] } = await c.query(
        `SELECT ad, simge FROM items WHERE id=$1`, [cal.urun_id]).catch(() => ({ rows: [] }));
      const kalemAd = kal ? `${kal.simge || ''} ${kal.ad}`.trim() : cal.urun_id;
      const yanYazi = (yan && yanAdet)
        ? ` Ayrıca ${yanAdet} adet ${yanAd || yan} çıktı.` : '';
      await bildirim.ekle(c, {
        playerId, tur: 'islem',
        baslik: `${tipAd} bitti`,
        mesaj: `${cikti} adet ${kalemAd} ${nereye} eklendi.${yanYazi}` }); }

    return { urun: cal.urun_id, cikti, nereye, yan, yanAdet, yanAd };
  });
}

module.exports = { durum, basla, topla, bulunduguYer, ucretSiniri };
