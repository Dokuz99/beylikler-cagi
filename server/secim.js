// BEYLİKLER ÇAĞI - Seçim sistemi
// Hanedan 15 günde bir seçimle değişir. Adaylar 5 kişilik grup kurar,
// kişi başı 500 akçe öder ve tüm özellikleri 250 olmalıdır.
// Kazanan grubun üyeleri divandaki görevleri paylaşır.
const inv = require('./inventory');
const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

const GOREVLER = ['bey', 'sancakbeyi', 'kadi', 'beylerbeyi', 'defterdar'];
const GOREV_AD = {
  bey: 'Bey', sancakbeyi: 'Sancakbeyi', kadi: 'Kadı',
  beylerbeyi: 'Beylerbeyi', defterdar: 'Defterdar'
};

// Admin oyuncular adaylık şartlarına takılmaz
async function yoneticiMi(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT admin FROM players WHERE id=$1`, [playerId]);
  return !!(p && p.admin);
}

async function kurallar(c) {
  return {
    sureSaat: sayi(duz(await ayar(c, 'secim_sure_saat', 360))),
    katilim: sayi(duz(await ayar(c, 'secim_katilim_akce', 500))),
    ozellikSinir: sayi(duz(await ayar(c, 'secim_ozellik_sinir', 250))),
    grupBuyukluk: sayi(duz(await ayar(c, 'secim_grup_buyukluk', 5)))
  };
}

// Açık seçim var mı? Yoksa yeni dönem açar.
async function acikSecim(c, beylikId) {
  const { rows: [s] } = await c.query(
    `SELECT * FROM secimler WHERE beylik_id=$1 AND durum IN ('adaylik','oylama')
      ORDER BY id DESC LIMIT 1`, [beylikId]);
  if (s) return s;
  const k = await kurallar(c);
  const { rows: [donem] } = await c.query(
    `SELECT COALESCE(MAX(donem),0)+1 AS d FROM secimler WHERE beylik_id=$1`, [beylikId]);
  const { rows: [yeni] } = await c.query(
    `INSERT INTO secimler (beylik_id, donem, bitis, durum)
     VALUES ($1,$2, now() + ($3 || ' hours')::interval, 'adaylik') RETURNING *`,
    [beylikId, Number(donem.d), k.sureSaat]);
  return yeni;
}

// Seçim ekranı: durum, gruplar, oylar, divan
async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username, guc, zeka, karizma, akce, admin FROM players WHERE id=$1`,
      [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const k = await kurallar(c);
    const s = await acikSecim(c, p.beylik_id);

    const { rows: gruplar } = await c.query(
      `SELECT g.id, g.ad, g.kurucu_id, pl.username AS kurucu,
              (SELECT COUNT(*) FROM secim_uyeleri u WHERE u.grup_id=g.id) AS uye,
              (SELECT COUNT(*) FROM secim_oylari o WHERE o.grup_id=g.id) AS oy
         FROM secim_gruplari g
         JOIN players pl ON pl.id = g.kurucu_id
        WHERE g.secim_id=$1 ORDER BY g.id`, [s.id]);

    for (const g of gruplar) {
      const { rows: uyeler } = await c.query(
        `SELECT u.gorev, u.player_id, pl.username
           FROM secim_uyeleri u JOIN players pl ON pl.id = u.player_id
          WHERE u.grup_id=$1 ORDER BY u.id`, [g.id]);
      g.uyeler = uyeler;
    }

    const { rows: [benimOym] } = await c.query(
      `SELECT grup_id FROM secim_oylari WHERE secim_id=$1 AND player_id=$2`,
      [s.id, playerId]);
    const { rows: [benimGrubum] } = await c.query(
      `SELECT u.grup_id FROM secim_uyeleri u
         JOIN secim_gruplari g ON g.id=u.grup_id
        WHERE g.secim_id=$1 AND u.player_id=$2`, [s.id, playerId]);

    const { rows: divan } = await c.query(
      `SELECT o.gorev, pl.username FROM offices o
         JOIN players pl ON pl.id=o.player_id
        WHERE o.beylik_id=$1 AND o.aktif=TRUE ORDER BY o.id`, [p.beylik_id])
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });

    // Adaylık şartı: tüm özellikler sınırda mı? (admin için aranmaz)
    const yonetici = !!p.admin;
    const ozellikTam = yonetici || (Number(p.guc) >= k.ozellikSinir
      && Number(p.zeka) >= k.ozellikSinir
      && Number(p.karizma) >= k.ozellikSinir);

    return {
      k,
      secim: { id: s.id, donem: s.donem, durum: s.durum, bitis: s.bitis },
      gruplar,
      divan,
      benimGrup: benimGrubum ? benimGrubum.grup_id : null,
      oyum: benimOym ? benimOym.grup_id : null,
      uygun: { ozellikTam, akce: Number(p.akce),
        akceYeter: yonetici || Number(p.akce) >= k.katilim, yonetici },
      benimOzellik: { guc: Number(p.guc), zeka: Number(p.zeka), karizma: Number(p.karizma) },
      yonetici,
      gorevler: GOREVLER.map(g2 => ({ kod: g2, ad: GOREV_AD[g2] }))
    };
  } finally { c.release(); }
}

// Grup kur: kurucu 500 akçe öder, özellikleri 250 olmalı
async function grupKur(pool, playerId, ad) {
  ad = String(ad || '').trim().slice(0, 40) || 'İsimsiz Grup';
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, guc, zeka, karizma, akce, admin FROM players WHERE id=$1 FOR UPDATE`,
      [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const k = await kurallar(c);
    const yonetici = !!p.admin;
    // Admin şartlara takılmaz
    if (!yonetici && (Number(p.guc) < k.ozellikSinir || Number(p.zeka) < k.ozellikSinir
      || Number(p.karizma) < k.ozellikSinir))
      throw new Error(`Aday olmak için tüm özelliklerin ${k.ozellikSinir} olmalı`);
    const s = await acikSecim(c, p.beylik_id);
    if (s.durum !== 'adaylik') throw new Error('Bu seçimde adaylık süresi kapandı');

    const { rows: mevcut } = await c.query(
      `SELECT 1 FROM secim_uyeleri u JOIN secim_gruplari g ON g.id=u.grup_id
        WHERE g.secim_id=$1 AND u.player_id=$2`, [s.id, playerId]);
    if (mevcut.length) throw new Error('Bu seçimde zaten bir gruptasın');

    // Admin katılım ücreti ödemez
    const odenen = yonetici ? 0 : k.katilim;
    if (!yonetici) {
      const { rowCount } = await c.query(
        `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [k.katilim, playerId]);
      if (!rowCount)
        throw new Error(`Katılım ücreti ${k.katilim} akçe, kasanda ${p.akce} var`);
      await c.query(`UPDATE beyliks SET hazine = hazine + $1 WHERE id=$2`,
        [k.katilim, p.beylik_id]);
    }

    const { rows: [g] } = await c.query(
      `INSERT INTO secim_gruplari (secim_id, ad, kurucu_id, katilim_odedi)
       VALUES ($1,$2,$3,$4) RETURNING id`, [s.id, ad, playerId, odenen]);
    await c.query(
      `INSERT INTO secim_uyeleri (grup_id, player_id, gorev, odeme)
       VALUES ($1,$2,'bey',$3)`, [g.id, playerId, odenen]);

    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Yeni aday grubu', mesaj: `${ad} seçime katıldı` });
    return { grupId: g.id, ad, odenen, yonetici };
  });
}

// Gruba katıl: kişi başı 500 akçe, boş bir görev seçilir
async function grubaKatil(pool, playerId, grupId, gorev) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, guc, zeka, karizma, akce, admin FROM players WHERE id=$1 FOR UPDATE`,
      [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const k = await kurallar(c);
    const yonetici = !!p.admin;
    if (!yonetici && (Number(p.guc) < k.ozellikSinir || Number(p.zeka) < k.ozellikSinir
      || Number(p.karizma) < k.ozellikSinir))
      throw new Error(`Aday olmak için tüm özelliklerin ${k.ozellikSinir} olmalı`);

    const { rows: [g] } = await c.query(
      `SELECT * FROM secim_gruplari WHERE id=$1`, [grupId]);
    if (!g) throw new Error('Grup bulunamadı');
    const { rows: [s] } = await c.query(
      `SELECT * FROM secimler WHERE id=$1`, [g.secim_id]);
    if (s.durum !== 'adaylik') throw new Error('Bu seçimde adaylık süresi kapandı');

    const { rows: mevcut } = await c.query(
      `SELECT 1 FROM secim_uyeleri u JOIN secim_gruplari g2 ON g2.id=u.grup_id
        WHERE g2.secim_id=$1 AND u.player_id=$2`, [s.id, playerId]);
    if (mevcut.length) throw new Error('Bu seçimde zaten bir gruptasın');

    const { rows: [dolu] } = await c.query(
      `SELECT COUNT(*) AS n FROM secim_uyeleri WHERE grup_id=$1`, [grupId]);
    if (Number(dolu.n) >= k.grupBuyukluk)
      throw new Error(`Grup dolu (en fazla ${k.grupBuyukluk} kişi)`);

    // Görev verilmediyse boş olan ilk görevi al
    let gorevKod = String(gorev || '');
    if (!GOREVLER.includes(gorevKod)) {
      const { rows: bos } = await c.query(
        `SELECT g2.kod FROM (SELECT unnest($1::text[]) AS kod) g2
          WHERE NOT EXISTS (SELECT 1 FROM secim_uyeleri u
                             WHERE u.grup_id=$2 AND u.gorev=g2.kod) LIMIT 1`,
        [GOREVLER, grupId]);
      if (!bos.length) throw new Error('Grupta boş görev kalmadı');
      gorevKod = bos[0].kod;
    }
    const { rows: alinmis } = await c.query(
      `SELECT 1 FROM secim_uyeleri WHERE grup_id=$1 AND gorev=$2`, [grupId, gorevKod]);
    if (alinmis.length) throw new Error(`${GOREV_AD[gorevKod]} görevi bu grupta dolu`);

    const odenen = yonetici ? 0 : k.katilim;
    if (!yonetici) {
      const { rowCount } = await c.query(
        `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [k.katilim, playerId]);
      if (!rowCount)
        throw new Error(`Katılım ücreti ${k.katilim} akçe, kasanda ${p.akce} var`);
      await c.query(`UPDATE beyliks SET hazine = hazine + $1 WHERE id=$2`,
        [k.katilim, p.beylik_id]);
      await c.query(`UPDATE secim_gruplari SET katilim_odedi = katilim_odedi + $1 WHERE id=$2`,
        [k.katilim, grupId]);
    }

    await c.query(
      `INSERT INTO secim_uyeleri (grup_id, player_id, gorev, odeme)
       VALUES ($1,$2,$3,$4)`, [grupId, playerId, gorevKod, odenen]);
    return { grupId, gorev: gorevKod, gorevAd: GOREV_AD[gorevKod], odenen, yonetici };
  });
}

// Oy ver
async function oyVer(pool, playerId, grupId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    const { rows: [g] } = await c.query(
      `SELECT * FROM secim_gruplari WHERE id=$1`, [grupId]);
    if (!g) throw new Error('Grup bulunamadı');
    const { rows: [s] } = await c.query(
      `SELECT * FROM secimler WHERE id=$1`, [g.secim_id]);
    if (s.durum !== 'oylama')
      throw new Error('Oy verme süresi açık değil');

    const { rows: uyeMi } = await c.query(
      `SELECT 1 FROM secim_uyeleri u JOIN secim_gruplari g2 ON g2.id=u.grup_id
        WHERE g2.secim_id=$1 AND u.player_id=$2`, [s.id, playerId]);
    if (uyeMi.length) throw new Error('Adaylar oy veremez; kendi grubuna oy düşmez');

    await c.query(
      `INSERT INTO secim_oylari (secim_id, grup_id, player_id) VALUES ($1,$2,$3)
       ON CONFLICT (secim_id, player_id)
       DO UPDATE SET grup_id=EXCLUDED.grup_id, at=now()`,
      [s.id, grupId, playerId]);
    return { secimId: s.id, grupId };
  });
}

// Adaylığı bitir: oylama başlasın
async function oylamayaGec(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    const s = await acikSecim(c, p.beylik_id);
    if (s.durum !== 'adaylik') return { durum: s.durum };
    const { rows: [n] } = await c.query(
      `SELECT COUNT(*) AS n FROM secim_gruplari WHERE secim_id=$1`, [s.id]);
    if (Number(n.n) < 2) throw new Error('Oylama için en az 2 grup gerekli');
    await c.query(`UPDATE secimler SET durum='oylama' WHERE id=$1`, [s.id]);
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Oylama başladı', mesaj: 'Beylik oylaması için oy ver' });
    return { durum: 'oylama' };
  });
}

// Sonucu işle: kazanan grubu divana yerleştir
async function sonuclandir(c, s) {
  const { rows: [kazanan] } = await c.query(
    `SELECT g.id, g.ad,
            (SELECT COUNT(*) FROM secim_oylari o WHERE o.grup_id=g.id) AS oy
       FROM secim_gruplari g WHERE g.secim_id=$1
      ORDER BY oy DESC, g.id LIMIT 1`, [s.id]);
  if (!kazanan || Number(kazanan.oy) === 0) {
    await c.query(`UPDATE secimler SET durum='iptal' WHERE id=$1`, [s.id]);
    await c.query(
      `INSERT INTO sayginlik_log (beylik_id, degisim, sebep, yeni_deger)
       SELECT $1, 0, 'seçim katılımsız geçti', sayginlik FROM beyliks WHERE id=$1`,
      [s.beylik_id]);
    return { iptal: true };
  }

  const { rows: uyeler } = await c.query(
    `SELECT u.player_id, u.gorev, pl.username FROM secim_uyeleri u
       JOIN players pl ON pl.id=u.player_id
      WHERE u.grup_id=$1 ORDER BY u.id`, [kazanan.id]);

  // Önce beylikteki bütün divan görevleri kapatılır: her görev tek kişiye verilir
  await c.query(`UPDATE offices SET aktif=FALSE WHERE beylik_id=$1`, [s.beylik_id]);

  // Aynı görev iki kişiye düşmesin: görev bazında tek kayıt açılır
  const verilenler = new Set();
  for (const u of uyeler) {
    if (verilenler.has(u.gorev)) continue;
    verilenler.add(u.gorev);
    await c.query(
      `INSERT INTO offices (beylik_id, player_id, gorev, secim_id, aktif)
       VALUES ($1,$2,$3,$4,TRUE)`, [s.beylik_id, u.player_id, u.gorev, s.id]);
  }
  // Bey (grup lideri) tahta oturur
  const bey = uyeler.find(u => u.gorev === 'bey') || uyeler[0];

  // Önceki bey kimdi? Aynı kişi yeniden seçilmediyse beylikten atılır.
  const { rows: [eskiTaht] } = await c.query(
    `SELECT player_id FROM taht WHERE beylik_id=$1`, [s.beylik_id]);
  const eskiBey = eskiTaht ? Number(eskiTaht.player_id) : null;

  await c.query(
    `INSERT INTO taht (beylik_id, player_id) VALUES ($1,$2)
     ON CONFLICT (beylik_id) DO UPDATE SET player_id=EXCLUDED.player_id, oturdu=now()`,
    [s.beylik_id, bey.player_id]);

  // Eski bey yeniden seçilmediyse: divan görevi kapanır, tahttan düşer ve
  // beyliğinden çıkarılır. Yeni bey tahta oturur.
  let kovulan = null;
  if (eskiBey && eskiBey !== Number(bey.player_id)) {
    const { rows: [eskiKisi] } = await c.query(
      `SELECT username, beylik_id FROM players WHERE id=$1`, [eskiBey]);
    if (eskiKisi) {
      // Bey olarak kaldığı yerden çıkarılır; divan görevleri kapanır
      await c.query(
        `UPDATE offices SET aktif=FALSE WHERE beylik_id=$1 AND player_id=$2`,
        [s.beylik_id, eskiBey]).catch(e => { if (e.code !== '42P01') throw e; });

      // Başka beyliğe geçer: en küçük id'li farklı beyliğe yerleştirilir
      const { rows: [yeniYer] } = await c.query(
        `SELECT id, ad FROM beyliks WHERE id <> $1 ORDER BY id LIMIT 1`, [s.beylik_id]);
      if (yeniYer) {
        await c.query(
          `UPDATE players SET beylik_id=$2, bulundugu_beylik=$2 WHERE id=$1`,
          [eskiBey, yeniYer.id]);
        await c.query(
          `DELETE FROM taht WHERE beylik_id=$1 AND player_id=$2`,
          [s.beylik_id, eskiBey]).catch(e => { if (e.code !== '42P01') throw e; });
        kovulan = { username: eskiKisi.username, yeniBeylik: yeniYer.ad };
        await bildirim.ekle(c, { playerId: eskiBey, tur: 'islem',
          baslik: 'Beyliğinden çıkarıldın',
          mesaj: `Seçimi kaybettin; ${yeniYer.ad} Beyliği'ne gönderildin` });
      }
    }
  }
  await c.query(`UPDATE secimler SET durum='bitti', kazanan_grup=$1 WHERE id=$2`,
    [kazanan.id, s.id]);
  await bildirim.ekle(c, { beylikId: s.beylik_id, tur: 'beylik',
    baslik: 'Seçim sonuçlandı',
    mesaj: `${kazanan.ad} kazandı (${kazanan.oy} oy). Bey: ${bey.username}`
      + (kovulan ? ` · Önceki bey ${kovulan.username} beyliğinden çıkarıldı` : '') });
  return { kazanan: kazanan.ad, oy: Number(kazanan.oy), bey: bey.username,
    divan: uyeler, kovulan };
}

// Gün sonu: süresi geçen seçimleri ilerlet
async function secimGunSonu(pool) {
  const c = await pool.connect();
  try {
    const { rows: aciklar } = await c.query(
      `SELECT * FROM secimler WHERE durum IN ('adaylik','oylama')`);
    const rapor = [];
    for (const s of aciklar) {
      const gecti = new Date(s.bitis) <= new Date();
      if (s.durum === 'adaylik' && !gecti) continue;
      if (s.durum === 'adaylik') {
        const { rows: [n] } = await c.query(
          `SELECT COUNT(*) AS n FROM secim_gruplari WHERE secim_id=$1`, [s.id]);
        if (Number(n.n) < 2) {
          await c.query(`UPDATE secimler SET durum='iptal' WHERE id=$1`, [s.id]);
          rapor.push({ beylik: s.beylik_id, sonuc: 'aday az olduğu için iptal' });
          continue;
        }
        await c.query(
          `UPDATE secimler SET durum='oylama', bitis = now() + interval '1 day' WHERE id=$1`,
          [s.id]);
        rapor.push({ beylik: s.beylik_id, sonuc: 'oylama başladı' });
        continue;
      }
      const r = await sonuclandir(c, s);
      rapor.push({ beylik: s.beylik_id, ...r });
    }
    return { rapor };
  } finally { c.release(); }
}

// Admin: seçim beklemeden doğrudan bey olur, tahta oturur ve divana yerleşir
async function dogrudanBey(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username, admin FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (!p.admin) throw new Error('Bu işlem yalnızca yöneticilere açık');

    // Tahta otur
    await c.query(
      `INSERT INTO taht (beylik_id, player_id) VALUES ($1,$2)
       ON CONFLICT (beylik_id) DO UPDATE SET player_id=EXCLUDED.player_id, oturdu=now()`,
      [p.beylik_id, playerId]);

    // Divanda bey görevini al (varsa güncelle)
    await c.query(
      `UPDATE offices SET aktif=FALSE WHERE beylik_id=$1 AND gorev='bey'`, [p.beylik_id]);
    await c.query(
      `INSERT INTO offices (beylik_id, player_id, gorev, aktif)
       VALUES ($1,$2,'bey',TRUE)`, [p.beylik_id, playerId]);

    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Bey değişti', mesaj: `${p.username} beyliğin beyi oldu` });
    return { bey: playerId, beylik: p.beylik_id };
  });
}

module.exports = { durum, grupKur, grubaKatil, oyVer, oylamayaGec, secimGunSonu,
  dogrudanBey, GOREVLER, GOREV_AD, kurallar };
