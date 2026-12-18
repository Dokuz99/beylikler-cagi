// BEYLİKLER ÇAĞI - İş günü döngüsü
// Sunucu ayakta olduğu her saat bir iş günü geçer. Gün sonunda:
//  1) beylikler vergi toplar (beylik.gunSonu)
//  2) oyuncuların karın sayacı sıfırlanır, doymayan özellik kaybeder (karakter.gunSonu)
//  3) ağıl ürünleri toplanır, tarlalar ilerler
const beylik = require('./beylik');
const karakter = require('./karakter');
const agil = require('./agil');
const tarim = require('./tarim');
const secim = require('./secim');

const SAAT_MS = 60 * 60 * 1000;

async function dongu(pool) {
  const basladi = Date.now();
  try {
    const b = await beylik.gunSonu(pool);
    console.log('Gün sonu — beylikler: ' +
      b.rapor.map(r => `${r.beylik} (vergi:${r.vergi}, saygınlık:${r.sayginlik})`).join(' | '));
  } catch (e) { console.error('Beylik gün sonu hatası:', e.message); }

  try {
    const k = await karakter.gunSonu(pool);
    console.log(`Gün sonu — karakter: ${k.oyuncu} oyuncu işlendi`);
  } catch (e) { console.error('Karakter gün sonu hatası:', e.message); }

  try {
    try {
      const ma = await beylik.merkezAgilGun(pool);
      console.log('Gün sonu — merkez ağılı: ' + ma.islenen + ' beylik');
    } catch (e) { console.error('Merkez ağılı hatası:', e.message); }

    const s = await secim.secimGunSonu(pool);
    if (s.rapor.length)
      console.log('Gün sonu — seçim: ' +
        s.rapor.map(r => `${r.beylik} (${r.sonuc || r.kazanan || '-'})`).join(' | '));
  } catch (e) { console.error('Seçim gün sonu hatası:', e.message); }

  console.log('İş günü tamamlandı (' + ((Date.now() - basladi) / 1000).toFixed(1) + ' sn)');
}

function baslat(pool) {
  setInterval(() => dongu(pool).catch(e => console.error('Döngü hatası:', e.message)), SAAT_MS);
  console.log('İş günü döngüsü kuruldu (1 saat = 1 iş günü).');
}

module.exports = { baslat, dongu };
