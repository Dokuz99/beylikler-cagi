// BEYLİKLER ÇAĞI - Tarla ve ağıl için iş ilanı; tarla/ağıl kilidi
const inv = require('./inventory');

async function adminMi(c, playerId) {
  const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [playerId]);
  return !!(p && p.admin);
}
async function sureHesapla(c, playerId, saat) {
  if (await adminMi(c, playerId)) return 1000;
  return Number(saat) * 60 * 60 * 1000;
}

const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

async function ucretSinir(c) {
  return sayi(duz(await ayar(c, 'isci_ucret_ust_sinir', 50)));
}

// Oyuncunun kendi tarlası/ağılı için ilan açması
async function tarlaAgilIlanAc(pool, playerId, body) {
  const tip = String(body.tip || '');
  const ucret = Number(body.ucret || 0);
  if (!['tarla', 'agil'].includes(tip)) throw new Error('İlan tipi tarla ya da agil olmalı');
  if (!Number.isInteger(ucret) || ucret < 0) throw new Error('Geçersiz ücret');

  return tx(pool, async c => {
    const ust = await ucretSinir(c);
    if (ucret > ust) throw new Error(`Ücret en fazla ${ust} akçe olabilir`);

    const { rows: [p] } = await c.query(
      `SELECT id, beylik_id, akce FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (Number(p.akce) < ucret)
      throw new Error(`Ücret için ${ucret} akçe gerekiyor, akçen ${p.akce}`);

    const notlar = require('./notlar');

    // İLAN AÇILIRKEN MALZEME KONTROLÜ
    // Ekim ilanı için tohum, ağıl ilanı için araç çadırda/envanterde olmalı.
    const isTuru0 = String(body.isTuru || (tip === 'tarla' ? 'ekim' : 'toplam'));
    const hedef0 = String(body.hedefUrun || body.urun || '');
    if (tip === 'tarla' && isTuru0 === 'ekim') {
      const tohum = hedef0 || 'bugday';
      const varTohum = await notlar.malzemeVarMi(c, playerId, tohum, 1);
      if (!varTohum) {
        const m = `Çadırda ${notlar.MALZEME_AD[tohum] || tohum} yok; ekim ilanı açılamadı.`;
        await notlar.not(c, playerId, 'tarla', m);
        throw new Error(m);
      }
    }
    if (tip === 'agil') {
      const arac = (isTuru0 === 'sut') ? 'kova'
                 : (isTuru0 === 'kesim' || isTuru0 === 'kirpma') ? 'bicak' : null;
      if (arac) {
        const varArac = await notlar.malzemeVarMi(c, playerId, arac, 1);
        if (!varArac) {
          const m = `Çadırda ${notlar.MALZEME_AD[arac] || arac} yok; ${isTuru0} ilanı açılamadı.`;
          await notlar.not(c, playerId, 'agil', m);
          throw new Error(m);
        }
      }
    }

    // OLGUNLUK: hayvan alındıktan 1 gün sonra ilan açılır.
    // Admin bu bekleme kuralına takılmaz (deneme için).
    if (tip === 'agil') {
      const hedefTur = String(body.hedefUrun || body.urun || '').trim();
      const admin = await adminMi(c, playerId);
      if (hedefTur && !admin) {
        const { rows: [olgun] } = await c.query(
          `SELECT COUNT(*) AS n FROM hayvanlar h
             JOIN agillar a ON a.id = h.agil_id
            WHERE a.id=$1 AND h.tur=$2 AND h.kesildi=FALSE
              AND EXTRACT(EPOCH FROM (now() - h.alindi)) >= 86400`,
          [Number(body.agilId), hedefTur])
          .catch(async () => {
            const r = await c.query(
              `SELECT COUNT(*) AS n FROM hayvanlar
                WHERE agil_id=$1 AND tur=$2 AND kesildi=FALSE`,
              [Number(body.agilId), hedefTur]);
            return { rows: r.rows };
          });
        if (Number(olgun.n) < 1) {
          const m = `Bu ${hedefTur} henüz 1 günlük olmadı. `
            + 'Hayvan alındıktan 1 gün sonra iş ilanı açılır. Bekledikçe verim artar.';
          await notlar.not(c, playerId, 'agil', m);
          throw new Error(m);
        }
      }
    }

    let yerId, kilitli;
    if (tip === 'tarla') {
      const { rows: [t] } = await c.query(
        `SELECT * FROM tarlalar WHERE id=$1 AND player_id=$2 FOR UPDATE`,
        [Number(body.tarlaId), playerId]);
      if (!t) throw new Error('Tarla bulunamadı');
      if (t.kilitli) throw new Error('Bu tarla şu an başka bir iş için kilitli');
      yerId = t.id; kilitli = 'tarlalar';
    } else {
      const { rows: [a] } = await c.query(
        `SELECT * FROM agillar WHERE id=$1 AND player_id=$2 FOR UPDATE`,
        [Number(body.agilId), playerId]);
      if (!a) throw new Error('Ağıl bulunamadı');
      if (a.kilitli) throw new Error('Bu ağıl şu an başka bir iş için kilitli');
      yerId = a.id; kilitli = 'agillar';
    }

    // İş türü ve hedef ürün kaydedilir:
    // tarla: ekim/hasat + buğday|mısır · ağıl: yumurta|sut|kirpma|kesim + hayvan
    const isTuru = String(body.isTuru || (tip === 'tarla' ? 'ekim' : 'toplam'));
    const hedefUrun = String(body.hedefUrun || body.urun || '');

    const { rows: [i] } = await c.query(
      `INSERT INTO ilanlar (beylik_id, tip, ucret, kontenjan, veren_id, is_turu, hedef_urun,
                            ${tip === 'tarla' ? 'tarla_id' : 'agil_id'})
       VALUES ($1,$2,$3,1,$4,$5,$6,$7) RETURNING id`,
      [p.beylik_id, tip, ucret, playerId, isTuru, hedefUrun || null, yerId]);
    await c.query(`UPDATE ${kilitli} SET kilitli=TRUE WHERE id=$1`, [yerId]);
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'İlan açıldı',
      mesaj: `${tip} · ${isTuru} · ${ucret} akçe · ${kilitli === 'tarlalar' ? 'tarla' : 'ağıl'} kilitlendi` });
    return { ilanId: i.id, tip, ucret, yerId, isTuru, hedefUrun };
  });
}

// İşçi tarla/ağıl ilanını alır: tarla/ağıl kilitli kalır, iş süresi işler
async function tarlaAgilIseGir(pool, playerId, ilanId) {
  return tx(pool, async c => {
    const { rows: [i] } = await c.query(
      `SELECT * FROM ilanlar WHERE id=$1 AND aktif=TRUE FOR UPDATE`, [ilanId]);
    if (!i) throw new Error('İlan bulunamadı');
    if (!['tarla', 'agil'].includes(i.tip)) throw new Error('Bu ilan tarla/ağıl ilanı değil');
    if (i.dolu >= i.kontenjan) throw new Error('İlan kontenjanı doldu');
    if (i.veren_id === playerId) throw new Error('Kendi ilanına giremezsin');

    const { rows: [p] } = await c.query(`SELECT * FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün');

    // Malzeme kontrolü yapılmaz: ilan verenin çadırında ürün olmasa da iş kabul edilir.

    const saat = sayi(duz(await ayar(c, 'is_gunu_saat', 1)));
    const bitis = new Date(Date.now() + await sureHesapla(c, playerId, saat));

    // Çalışma kaydında urun_id zorunludur: hedef ürün (tarla) ya da hayvan (ağıl)
    let urunId = (typeof i.hedef_urun === 'string' && i.hedef_urun)
              || (typeof i.urun_id === 'string' && i.urun_id) || null;
    if (!urunId) {
      urunId = i.tip === 'tarla' ? 'bugday'
             : i.tip === 'agil'  ? 'tavuk'
             : i.tip === 'odun'  ? 'odun' : 'altin';
    }
    const { rows: [kontrol] } = await c.query(
      `SELECT id FROM items WHERE id=$1`, [urunId]);
    if (!kontrol) {
      const { rows: [ilk] } = await c.query(
        `SELECT id FROM items ORDER BY id LIMIT 1`);
      if (!ilk) throw new Error('Ürün kataloğu boş; tablolar kurulmamış olabilir');
      urunId = ilk.id;
    }

    // arac_id ZORUNLUDUR. Araçsız işlerde (tarla, ağıl) katalogda bulunan
    // bir ürün yazılır ki kural ihlali olmasın.
    let aracId = 'cadir_esya';
    const { rows: [aracVar] } = await c.query(
      `SELECT id FROM items WHERE id=$1`, [aracId]);
    if (!aracVar) {
      const { rows: [ilk2] } = await c.query(`SELECT id FROM items ORDER BY id LIMIT 1`);
      if (!ilk2) throw new Error('Ürün kataloğu boş; tablolar kurulmamış olabilir');
      aracId = ilk2.id;
    }

    const { rows: [cal] } = await c.query(
      `INSERT INTO calismalar (player_id, ilan_id, tip, urun_id, arac_id, ucret, bitis)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, bitis`,
      [playerId, i.id, i.tip, urunId, aracId, i.ucret, bitis]);
    await c.query(`UPDATE ilanlar SET dolu = dolu + 1, aktif = FALSE WHERE id=$1`, [i.id]);
    await c.query(`UPDATE players SET busy_until=$2, busy_reason=$3 WHERE id=$1`,
      [playerId, bitis, 'İş: ' + i.tip]);
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'İşe girdin',
      mesaj: `${i.tip} işi · ücret ${i.ucret} akçe` });
    if (i.veren_id) await bildirim.ekle(c, { playerId: i.veren_id, tur: 'islem',
      baslik: 'İlanına işçi girdi', mesaj: `${i.tip} ilanına bir oyuncu girdi` });
    return { calismaId: cal.id, bitis, ucret: i.ucret, tip: i.tip };
  });
}

// İş bitti: ücret verenin akçesinden ödenir, tarla/ağıl kilidi açılır
async function tarlaAgilBitir(pool, playerId, calismaId) {
  return tx(pool, async c => {
    const { rows: [cal] } = await c.query(
      `SELECT * FROM calismalar WHERE id=$1 AND player_id=$2 FOR UPDATE`, [calismaId, playerId]);
    if (!cal) throw new Error('Çalışma bulunamadı');
    if (cal.teslim) throw new Error('Bu iş zaten teslim edildi');
    if (!(await adminMi(c, playerId)) && new Date(cal.bitis) > new Date())
      throw new Error('İş süresi henüz dolmadı');

    const { rows: [i] } = await c.query(
      `SELECT * FROM ilanlar WHERE id=$1 FOR UPDATE`, [cal.ilan_id]);
    if (!i) throw new Error('İlan bulunamadı');

    const { rows: [veren] } = await c.query(
      `SELECT akce FROM players WHERE id=$1 FOR UPDATE`, [i.veren_id]);
    if (!veren || Number(veren.akce) < i.ucret)
      throw new Error('İlanı veren oyuncunun akçesi yeterli değil');

    await c.query(`UPDATE players SET akce = akce - $1 WHERE id=$2`, [i.ucret, i.veren_id]);
    await c.query(`UPDATE players SET akce = akce + $1, busy_until=NULL, busy_reason=NULL
                    WHERE id=$2`, [i.ucret, playerId]);
    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);

    // Kilidi aç
    if (i.tarla_id) await c.query(`UPDATE tarlalar SET kilitli=FALSE WHERE id=$1`, [i.tarla_id]);
    if (i.agil_id) await c.query(`UPDATE agillar SET kilitli=FALSE WHERE id=$1`, [i.agil_id]);
    await c.query(`UPDATE ilanlar SET aktif=FALSE WHERE id=$1`, [i.id]);

    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'İş bitti, ücret ödendi',
      mesaj: `${i.tip} · ${i.ucret} akçe hesabına geçti` });
    return { ucret: i.ucret, tip: i.tip };
  });
}

module.exports = { tarlaAgilIlanAc, tarlaAgilIseGir, tarlaAgilBitir, ucretSinir };
