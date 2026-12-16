// BEYLİKLER ÇAĞI - Beylik iş ilanları: ödünç araç, çalışma, teslim
// Kural: İlanlar yalnızca ilanın verildiği beyliğin İÇİNDEKİ oyunculara görünür.
// İşe girmek için o beyliğe seyahat etmiş olmak gerekir.
const inv = require('./inventory');

async function adminMi(c, playerId) {
  const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [playerId]);
  return !!(p && p.admin);
}
async function sureHesapla(c, playerId, saat) {
  // Admin tüm işleri 3 saniyede yapar (admin_is_sn)
  if (await adminMi(c, playerId)) {
    const sn = sayi(duz(await ayar(c, 'admin_is_sn', 3))) || 3;
    return sn * 1000;
  }
  return Number(saat) * 60 * 60 * 1000;
}

const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

// Oyuncunun bulunduğu beylik
async function bulunduguBeylik(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT p.id, p.beylik_id, p.bulundugu_beylik, p.seyahat_bitis, p.busy_until,
            COALESCE(p.bulundugu_beylik, p.beylik_id) AS yer_id
       FROM players p WHERE p.id=$1`, [playerId]);
  return p;
}


// İlanı veren oyuncu ya da admin, ilanı kaldırabilir.
// Tarla/ağıl ilanı kaldırılırsa o yerin kilidi açılır; araç teslim edilmişse
// beyliğe geri döner, ücret ödenmemişse kimseye borç kalmaz.
async function ilanKaldir(pool, playerId, ilanId) {
  return tx(pool, async c => {
    const { rows: [i] } = await c.query(
      `SELECT * FROM ilanlar WHERE id=$1 FOR UPDATE`, [ilanId]);
    if (!i) throw new Error('İlan bulunamadı');
    if (!i.aktif) throw new Error('Bu ilan zaten kapalı');

    const { rows: [p] } = await c.query(
      `SELECT id, username, beylik_id, admin FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    // Yetki: ilanı veren kişi ya da admin
    const sahibi = i.veren_id && Number(i.veren_id) === Number(playerId);
    if (!sahibi && !p.admin)
      throw new Error('Bu ilanı yalnızca veren kişi ya da yönetici kaldırabilir');

    // Bitmemiş çalışma varsa önce onu kapat
    const { rows: calismalar } = await c.query(
      `SELECT * FROM calismalar WHERE ilan_id=$1 AND bitti=FALSE`, [ilanId]);
    for (const cal of calismalar) {
      // Ödünç verilen aracı beyliğe geri al
      if (cal.arac_id) {
        await inv.dus(c, cal.player_id, cal.arac_id, 1).catch(() => {});
        await inv.beylikEkle(c, i.beylik_id, cal.arac_id, 1);
      }
      await c.query(
        `UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    }

    // Tarla/ağıl kilidini aç
    if (i.tarla_id) await c.query(`UPDATE tarlalar SET kilitli=FALSE WHERE id=$1`, [i.tarla_id])
      .catch(e => { if (e.code !== '42703') throw e; });
    if (i.agil_id) await c.query(`UPDATE agillar SET kilitli=FALSE WHERE id=$1`, [i.agil_id])
      .catch(e => { if (e.code !== '42703') throw e; });

    await c.query(`UPDATE ilanlar SET aktif=FALSE WHERE id=$1`, [ilanId]);
    if (i.veren_id && Number(i.veren_id) !== Number(playerId)) {
      await bildirim.ekle(c, { playerId: i.veren_id, tur: 'islem',
        baslik: 'İlanın kaldırıldı', mesaj: `Yönetici ${i.tip} ilanını kaldırdı` });
    }
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'İlan kaldırıldı',
      mesaj: `${i.tip} ilanı kapatıldı` });
    return { ilanId: Number(ilanId), kaldirilan: calismalar.length };
  });
}

// Bulunduğun beyliğin tüm açık ilanlarını kaldır (yalnızca admin)
async function ilanlariSifirla(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT id, beylik_id, admin FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (!p.admin) throw new Error('Bu işlem yalnızca yöneticilere açık');

    const { rows: acik } = await c.query(
      `SELECT id FROM ilanlar WHERE beylik_id=$1 AND aktif=TRUE`, [p.beylik_id]);
    for (const r of acik) {
      const { rows: cal } = await c.query(
        `SELECT * FROM calismalar WHERE ilan_id=$1 AND bitti=FALSE`, [r.id]);
      for (const x of cal) {
        if (x.arac_id) {
          await inv.dus(c, x.player_id, x.arac_id, 1).catch(() => {});
          await inv.beylikEkle(c, p.beylik_id, x.arac_id, 1);
        }
        await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [x.id]);
      }
      await c.query(`UPDATE ilanlar SET aktif=FALSE WHERE id=$1`, [r.id]);
    }
    await c.query(`UPDATE tarlalar SET kilitli=FALSE WHERE beylik_id=$1`, [p.beylik_id])
      .catch(e => { if (e.code !== '42703') throw e; });
    await c.query(`UPDATE agillar SET kilitli=FALSE WHERE beylik_id=$1`, [p.beylik_id])
      .catch(e => { if (e.code !== '42703') throw e; });

    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'İş ilanları sıfırlandı',
      mesaj: `${acik.length} ilan yönetici tarafından kaldırıldı` });
    return { kaldirilan: acik.length };
  });
}

// Beylik adına ilan aç: maden ilanı için yalnızca beyliğin kendi madeni seçilir
async function ilanAc(pool, playerId, body) {
  const urunId = String(body.urunId || '');
  const ucret = Number(body.ucret || 0);
  const kontenjan = Number(body.kontenjan || 1);
  // tip verilmezse ürünün kaynağından anlaşılır
  let tip = String(body.tip || '');
  if (!Number.isInteger(ucret) || ucret < 0) throw new Error('Geçersiz ücret');
  if (!Number.isInteger(kontenjan) || kontenjan < 1 || kontenjan > 50)
    throw new Error('Kontenjan 1-50 arasında olmalı');
  if (!urunId) throw new Error('İlan açılacak ürün seçilmeli');

  return tx(pool, async c => {
    // Geçici yetki: beyliğe kayıtlı her oyuncu beyliği adına ilan açabilir.
    // Divan sistemi gelince bu yetki daraltılacak.
    const { rows: [p] } = await c.query(
      `SELECT id, beylik_id FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const { rows: [b] } = await c.query(
      `SELECT id, ad, hazine FROM beyliks WHERE id=$1 FOR UPDATE`, [p.beylik_id]);

    // Bu ürün gerçekten bu beyliğin kaynağı mı?
    const { rows: kaynak } = await c.query(
      `SELECT tip FROM kaynaklar WHERE beylik_id=$1 AND urun_id=$2`, [b.id, urunId]);
    if (!kaynak.length)
      throw new Error('Bu ürün beyliğin kaynağı değil; yalnızca kendi madenleri için ilan açılabilir');
    if (!tip) tip = kaynak[0].tip;
    if (!['odun', 'maden'].includes(tip)) throw new Error('İlan tipi odun ya da maden olmalı');

    const toplam = ucret * kontenjan;
    if (Number(b.hazine) < toplam)
      throw new Error(`Beyliğin kasasında ${b.hazine} akçe var, bu ilan için ${toplam} gerekiyor`);
    const aracId = tip === 'odun' ? 'balta' : 'kazma';

    const { rows: [arac] } = await c.query(
      `SELECT qty FROM beylik_envanter WHERE beylik_id=$1 AND item_id=$2`, [b.id, aracId]);
    if (!arac || Number(arac.qty) < kontenjan)
      throw new Error(`Beyliğin elinde yeterli ${aracId} yok (gereken ${kontenjan})`);

    // Beylik adına açılan ilanda veren_id boş bırakılır (beylik ilanı),
    // açan kişi açan_id'ye yazılır. Böylece listede "Beylik" olarak görünür.
    const { rows: [i] } = await c.query(
      `INSERT INTO ilanlar (beylik_id, tip, urun_id, arac_id, ucret, kontenjan,
                            veren_id, acan_id)
       VALUES ($1,$2,$3,$4,$5,$6,NULL,$7) RETURNING id`,
      [b.id, tip, urunId, aracId, ucret, kontenjan, playerId]);
    await bildirim.ekle(c, {
      beylikId: b.id, tur: 'beylik',
      baslik: 'Yeni iş ilanı', mesaj: `${b.ad}: ${tip} işi, ${ucret} akçe, ${kontenjan} kişi` });
    return { ilanId: i.id, beylik: b.ad, tip, urunId, aracId, ucret, kontenjan };
  });
}

// İlanlar yalnızca BULUNDUĞUN beyliğin ilanlarıdır
async function ilanlar(pool, playerId) {
  const c = await pool.connect();
  try {
    const p = await bulunduguBeylik(c, playerId);
    // Tarla/ağıl ilanlarında urun_id ve arac_id boş olabilir; bu yüzden
    // items tablolarına LEFT JOIN ile bağlanır.
    // Tarla/ağıl ilanlarında urun_id boş olabilir; iş türü ve hedef ürün ayrı alanlarda.
    const SORGU = `SELECT i.id, i.tip, i.urun_id, i.arac_id, i.ucret, i.kontenjan, i.dolu,
              i.created_at,
              i.veren_id, i.tarla_id, i.agil_id, i.is_turu, i.hedef_urun,
              CASE WHEN i.veren_id IS NULL THEN 'beylik' ELSE 'oyuncu' END AS kaynak,
              u.ad AS urun_ad, u.simge AS urun_simge,
              hu.ad AS hedef_ad, hu.simge AS hedef_simge,
              v.username AS veren,
              ac.username AS acan,
              b.ad AS beylik_ad, b.id AS beylik_id
         FROM ilanlar i
         JOIN beyliks b ON b.id = i.beylik_id
         LEFT JOIN items u ON u.id = i.urun_id
         LEFT JOIN items hu ON hu.id = i.hedef_urun
         LEFT JOIN players v ON v.id = i.veren_id
         LEFT JOIN players ac ON ac.id = i.acan_id
        WHERE i.aktif = TRUE AND i.beylik_id = $1
        ORDER BY i.created_at DESC`;

    const { rows } = await c.query(SORGU, [p.yer_id]);

    // Kendi beyliğinin ilanları (orada değilken bilgi olarak görünür)
    const { rows: benimBeylik } = await c.query(
      SORGU.replace('i.beylik_id = $1', 'i.beylik_id = $1 AND i.beylik_id <> $2'),
      [p.beylik_id, p.yer_id]);

    const { rows: [yer] } = await c.query(
      `SELECT id, ad, hazine FROM beyliks WHERE id=$1`, [p.yer_id]);
    const calismalar = await c.query(
      `SELECT id, tip, urun_id, arac_id, bitis, bitti, teslim FROM calismalar
        WHERE player_id=$1 ORDER BY basladi DESC LIMIT 20`, [playerId]);
    const araclar = await inv.beylikListele(c, p.beylik_id);

    return {
      yer, ilanlar: rows, uzaktaki: benimBeylik,
      calismalar: calismalar.rows,
      kendi_beyligim: p.yer_id === p.beylik_id,
      beylikEnvanter: araclar
    };
  } finally { c.release(); }
}

// İşe gir: BULUNDUĞUN beyliğin ilanıysa çalışabilirsin

// Çalışma kaydında urun_id ZORUNLUDUR. Beylik ilanlarında ürün bellidir;
// tarla/ağıl ilanlarında hedef ürün ya da tipin varsayılanı kullanılır.
function calismaUrun(i) {
  const aday = (typeof i.hedef_urun === 'string' && i.hedef_urun)
             || (typeof i.urun_id === 'string' && i.urun_id);
  if (aday) return aday;
  if (i.tip === 'tarla') return 'bugday';
  if (i.tip === 'agil')  return 'tavuk';
  if (i.tip === 'odun')  return 'odun';
  return 'altin';
}


// Çalışma kaydında arac_id ZORUNLUDUR. Araçsız işlerde (tarla, ağıl)
// katalogda bulunan bir ürün yazılır ki kural ihlali olmasın.
async function calismaArac(c, i, beylikIlani) {
  const aday = beylikIlani ? i.arac_id : 'cadir_esya';
  const { rows } = await c.query(`SELECT id FROM items WHERE id=$1`, [aday]);
  if (rows.length) return aday;
  const { rows: [ilk] } = await c.query(`SELECT id FROM items ORDER BY id LIMIT 1`);
  if (!ilk) throw new Error('Ürün kataloğu boş; tablolar kurulmamış olabilir');
  return ilk.id;
}

async function iseGir(pool, playerId, ilanId) {
  return tx(pool, async c => {
    const p0 = await bulunduguBeylik(c, playerId);
    const { rows: [i] } = await c.query(
      `SELECT * FROM ilanlar WHERE id=$1 AND aktif=TRUE FOR UPDATE`, [ilanId]);
    if (!i) throw new Error('İlan bulunamadı');
    if (i.beylik_id !== p0.yer_id)
      throw new Error('Bu ilan bulunduğun beyliğe ait değil. Çalışmak için o beyliğe seyahat etmelisin.');
    if (i.dolu >= i.kontenjan) throw new Error('İlan kontenjanı doldu');

    const { rows: [p] } = await c.query(`SELECT * FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    if (p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date())
      throw new Error('Yoldasın; seyahat bitmeden işe giremezsin');
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün');
    const { rows: [mevcut] } = await c.query(
      `SELECT 1 FROM calismalar WHERE player_id=$1 AND bitti=FALSE`, [playerId]);
    if (mevcut) throw new Error('Bitmemiş bir çalışman var');

    // Araç yalnızca beylik ilanlarında (odun/maden) beylik envanterinden ödünç verilir.
    // Tarla/ağıl ilanlarında araç işlemi yapılmaz; malzeme ilan verenin çadırından kullanılır.
    // Sur ilanı madencilik sayılmaz; araç ödünç verilmez.
    const surIlani = String(i.is_turu || '') === 'sur' || String(i.tip) === 'sur';
    const beylikIlani = !surIlani && (i.tip === 'odun' || i.tip === 'maden');
    if (beylikIlani) {
      await inv.beylikDus(c, i.beylik_id, i.arac_id, 1);
      await inv.ekle(c, playerId, i.arac_id, 1);
    }

    const gun = sayi(duz(await ayar(c, 'is_sure_gun', 1)));
    const saat = sayi(duz(await ayar(c, 'is_gunu_saat', 1)));
    const bitis = new Date(Date.now() + await sureHesapla(c, playerId, gun * saat));

    const { rows: [calisma] } = await c.query(
      `INSERT INTO calismalar (player_id, ilan_id, tip, urun_id, arac_id, ucret, bitis)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, bitis`,
      [playerId, i.id, i.tip, calismaUrun(i), await calismaArac(c, i, beylikIlani),
       i.ucret, bitis]);
    // Kontenjan dolunca ilan kaldırılır: tek kaynak 'dolu' (girişte artar).
    await c.query(
      `UPDATE ilanlar SET dolu = dolu + 1,
              aktif = (dolu + 1 < kontenjan) WHERE id=$1`, [i.id]);
    await c.query(`UPDATE players SET busy_until=$2, busy_reason=$3 WHERE id=$1`,
      [playerId, bitis, 'İş: ' + i.tip]);

    // NOBET ILANI: her basvuran oyuncu 1 nobetci sayilir.
    // Boylece savunma gercek kisi sayisindan hesaplanir; 1 kisi
    // basvurursa +5, 3 kisi basvurursa +15 gelir.
    if (i.is_turu === 'nobet' || i.tip === 'nobet') {
      const nS = sayi(duz(await ayar(c, 'nobetci_savunma', 5)));
      const nA = sayi(duz(await ayar(c, 'nobetci_saldiri', 5)));
      // Nöbet süresi: ilanın bitişi (iş süresi) kadar
      await c.query(
        `INSERT INTO nobetciler (beylik_id, player_id, adet, saldiri, savunma,
                                basladi, bitis)
         VALUES ($1,$2,1,$3,$4, now(), $5)`,
        [i.beylik_id, playerId, nA, nS, bitis])
        .catch(e => { if (e.code !== '42P01') throw e; });

    }
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'İşe girdin',
      mesaj: `${i.tip} işi · bitiş ${bitis.toLocaleString('tr-TR')} · ücret ${i.ucret} akçe` });
    if (i.veren_id) await bildirim.ekle(c, { playerId: i.veren_id, tur: 'islem',
      baslik: 'İlanına işçi girdi', mesaj: `${i.tip} ilanına bir oyuncu girdi` });
    return { calismaId: calisma.id, bitis, arac: i.arac_id, urun: i.urun_id, ucret: i.ucret };
  });
}

async function bitir(pool, playerId, calismaId) {
  return tx(pool, async c => {
    const { rows: [cal] } = await c.query(
      `SELECT * FROM calismalar WHERE id=$1 AND player_id=$2 FOR UPDATE`, [calismaId, playerId]);
    if (!cal) throw new Error('Çalışma bulunamadı');
    if (cal.teslim) throw new Error('Bu çalışma zaten teslim edildi');
    if (new Date(cal.bitis) > new Date())
      throw new Error('İş süresi henüz dolmadı');

    const { rows: [ilan] } = await c.query(
      `SELECT * FROM ilanlar WHERE id=$1 FOR UPDATE`, [cal.ilan_id]);
    const beylikId = ilan ? ilan.beylik_id : null;
    if (!beylikId) throw new Error('İlan bulunamadı');

    await inv.dus(c, playerId, cal.arac_id, 1);
    await inv.beylikEkle(c, beylikId, cal.arac_id, 1);

    const anahtar = cal.tip === 'odun' ? 'odun_cikti' : 'maden_cikti';
    let cikti = Math.max(1, sayi(duz(await ayar(c, anahtar, cal.tip === 'odun' ? 5 : 2))));
    let yan = null, yanAdet = 0, yanAd = null;

    if (cal.tip === 'maden') {
      // Madencilikte çıktı ve rezerv, doğa işindeki kuralla aynıdır
      const { rows: [m] } = await c.query(
        `SELECT id, rezerv, rezerv_max, yan_urun, yan_oran FROM kaynaklar
          WHERE beylik_id=$1 AND tip='maden' AND urun_id=$2 FOR UPDATE`,
        [beylikId, cal.urun_id]);
      if (m) {
        const enAz = sayi(duz(await ayar(c, 'maden_verim_min', 3)));
        const enCok = sayi(duz(await ayar(c, 'maden_verim_max', 12)));
        const oran = Math.max(0, Math.min(100,
          (Number(m.rezerv) / (Number(m.rezerv_max) || 1)) * 100));
        const alt = Math.round(enAz + (enCok - enAz) * (oran / 100) * 0.4);
        const ust = Math.round(enAz + (enCok - enAz) * (oran / 100));
        cikti = Math.max(enAz, alt + Math.floor(Math.random() * Math.max(1, ust - alt + 1)));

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
    }

    await inv.beylikEkle(c, beylikId, cal.urun_id, cikti);

    const { rows: [b] } = await c.query(
      `SELECT hazine FROM beyliks WHERE id=$1 FOR UPDATE`, [beylikId]);
    if (Number(b.hazine) < cal.ucret) throw new Error('Beyliğin kasasında yeterli akçe yok');
    await c.query(`UPDATE beyliks SET hazine = hazine - $1 WHERE id=$2`, [cal.ucret, beylikId]);
    await c.query(`UPDATE players SET akce = akce + $1, busy_until=NULL, busy_reason=NULL
                    WHERE id=$2`, [cal.ucret, playerId]);

    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'İş bitti, ücret ödendi',
      mesaj: `${cal.tip} · ${cal.ucret} akçe hesabına geçti` });
    return { urun: cal.urun_id, cikti, ucret: cal.ucret, arac: cal.arac_id,
      yan, yanAdet, yanAd };
  });
}

module.exports = { ilanAc, ilanlar, ilanKaldir, ilanlariSifirla, iseGir, bitir, bulunduguBeylik };
