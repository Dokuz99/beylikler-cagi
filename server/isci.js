// BEYLİKLER ÇAĞI - Tarla ve ağıl için iş ilanı; tarla/ağıl kilidi
const inv = require('./inventory');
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

    // MALZEME İLAN VERENDEN: işçinin kendi envanterinde olması gerekmez.
    // İlan verenin çadırında/envanterinde gereken ürün yoksa işe girilemez.
    const notlar = require('./notlar');
    const isTuru = i.is_turu || '';
    let gerekli = null;
    if (i.tip === 'tarla' && isTuru === 'ekim') gerekli = i.hedef_urun || 'bugday';
    if (i.tip === 'agil') {
      if (isTuru === 'sut') gerekli = 'kova';
      else if (isTuru === 'kesim' || isTuru === 'kirpma') gerekli = 'bicak';
    }
    if (gerekli) {
      const varMi = await notlar.malzemeVarMi(c, i.veren_id, gerekli, 1);
      if (!varMi) {
        const m = `İlanı verenin çadırında ${notlar.MALZEME_AD[gerekli] || gerekli} yok; işe girilemedi.`;
        await notlar.not(c, i.veren_id, i.tip, m);
        throw new Error(m);
      }
    }

    const saat = sayi(duz(await ayar(c, 'is_gunu_saat', 1)));
    const bitis = new Date(Date.now() + saat * 60 * 60 * 1000);

    // Çalışma kaydında urun_id zorunludur: hedef ürün (tarla) ya da hayvan (ağıl)
    let urunId = i.hedef_urun || i.urun_id || null;
    if (!urunId || typeof urunId !== 'string') {
      if (i.tip === 'tarla') urunId = 'bugday';
      else if (i.tip === 'agil') urunId = 'tavuk';
      else urunId = 'kereste';
    }
    const { rows: [kontrol] } = await c.query(
      `SELECT id FROM items WHERE id=$1`, [urunId]);
    if (!kontrol) urunId = 'bugday';   // katalogda yoksa geçerli bir ürüne düş

    const { rows: [cal] } = await c.query(
      `INSERT INTO calismalar (player_id, ilan_id, tip, urun_id, arac_id, ucret, bitis)
       VALUES ($1,$2,$3,$4,NULL,$5,$6) RETURNING id, bitis`,
      [playerId, i.id, i.tip, urunId, i.ucret, bitis]);
    await c.query(`UPDATE ilanlar SET dolu = dolu + 1, aktif = FALSE WHERE id=$1`, [i.id]);
    await c.query(`UPDATE players SET busy_until=$2, busy_reason=$3 WHERE id=$1`,
      [playerId, bitis, 'İş: ' + i.tip]);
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
    if (new Date(cal.bitis) > new Date()) throw new Error('İş süresi henüz dolmadı');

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

    return { ucret: i.ucret, tip: i.tip };
  });
}

module.exports = { tarlaAgilIlanAc, tarlaAgilIseGir, tarlaAgilBitir, ucretSinir };
