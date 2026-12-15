// BEYLİKLER ÇAĞI - Beylik yönetimi arayüzü
// Beylik Merkezi'nde kasa, saygınlık, vergi oranı, taht ve durum işaretleri.

// --- BEYLİK YÖNETİMİ --------------------------------------------------------
async function beylikYukle() {
  const yer = document.getElementById('beylikYonetim');
  if (!yer) return;   // Beylik Merkezi kapalıysa yükleme yapılmaz
  const v = await api('/beylik2');
  const b = v.beylik;
  const durumAd = { kutluk: 'Kıtlık', hastalik: 'Hastalık', savas: 'Savaş' };

  $('#beylikYonetim').innerHTML = `
    <div class="kartlar">
      <div class="kart"><span class="etiket">Beylik</span><strong>${b.ad}</strong></div>
      <div class="kart"><span class="etiket">Kasa</span><strong>${b.hazine} akçe</strong></div>
      <div class="kart"><span class="etiket">Saygınlık</span><strong>%${Number(b.sayginlik).toFixed(0)}</strong></div>
      <div class="kart"><span class="etiket">Vergi</span><strong>%${b.vergi_oran}</strong></div>
      <div class="kart"><span class="etiket">Oyuncu</span><strong>${v.oyuncuSayisi}</strong></div>
      <div class="kart"><span class="etiket">Taht</span><strong>${v.taht ? v.taht.username : 'boş'}</strong></div>
    </div>

    <h4>Vergi oranı (%)</h4>
    <div class="satir">
      <input type="number" min="0" max="100" value="${b.vergi_oran}" id="vergiOran" class="adetKutu" style="width:70px">
      <button id="vergiKaydet">Kaydet</button>
      <button id="tahtaDugme" hidden>Tahta otur</button>
    </div>
    <p class="hata" id="hataBeylik"></p>

    <h4>Beylik durumu</h4>
    <div class="satir">
      ${Object.entries(durumAd).map(([k, ad]) => `
        <button data-durum="${k}" data-deger="${b[k] ? 'false' : 'true'}">
          ${ad}: ${b[k] ? 'AÇIK — kapat' : 'kapalı — aç'}
        </button>`).join('')}
    </div>

    <h4>Divan</h4>
    ${v.divan && v.divan.length
      ? '<table><tr><th>Görev</th><th>Oyuncu</th></tr>' + v.divan
          .map(d => `<tr><td>${d.gorev}</td><td>${d.username}</td></tr>`).join('') + '</table>'
      : '<p class="bos">Divan henüz kurulmadı. Tahta oturan kişi beyliği yönetir.</p>'}

    <h4>Saygınlık geçmişi</h4>
    ${v.sayginlikLog && v.sayginlikLog.length
      ? '<table><tr><th>Değişim</th><th>Sebep</th><th>Yeni değer</th><th>Zaman</th></tr>' +
        v.sayginlikLog.map(l => `<tr><td>${Number(l.degisim) > 0 ? '+' : ''}${Number(l.degisim).toFixed(0)}</td>
          <td>${l.sebep}</td><td>%${Number(l.yeni_deger).toFixed(0)}</td>
          <td>${new Date(l.at).toLocaleString('tr-TR')}</td></tr>`).join('') + '</table>'
      : '<p class="bos">Henüz saygınlık değişimi yok.</p>'}
  `;

  $('#vergiKaydet').onclick = async () => {
    try {
      const oran = Number($('#vergiOran').value);
      await api('/beylik2/vergi', { method: 'POST', body: JSON.stringify({ oran }) });
      $('#hataBeylik').textContent = `Vergi oranı %${oran} olarak ayarlandı.`;
      await beylikYukle();
    } catch (e) { $('#hataBeylik').textContent = e.message; }
  };

  // Tahta otur / istifa: yalnızca yöneticilere görünür
  const ben = await api('/ben').catch(() => null);
  const admin = !!(ben && ben.player && ben.player.admin);
  const dugme = $('#tahtaDugme');
  if (admin && dugme) {
    dugme.hidden = false;
    dugme.textContent = v.tahtta ? 'Tahttan istifa et' : 'Tahta otur';
    dugme.onclick = async () => {
      try {
        if (v.tahtta) {
          await api('/beylik2/istifa', { method: 'POST' });
          $('#hataBeylik').textContent = 'Tahttan istifa ettin.';
        } else {
          await api('/beylik2/taht', { method: 'POST' });
          $('#hataBeylik').textContent = 'Tahta oturdun.';
        }
        await beylikYukle(); await merkezYukle();
      } catch (e) { $('#hataBeylik').textContent = e.message; }
    };
  } else if (dugme) {
    // Dugme yoksa (Beylik Merkezi kapali) hicbir sey yapilmaz.
    dugme.hidden = true;
  }

  $$('[data-durum]').forEach(b2 => b2.onclick = async () => {
    try {
      await api('/beylik2/durum', { method: 'POST', body: JSON.stringify({
        alan: b2.dataset.durum, deger: b2.dataset.deger }) });
      await beylikYukle();
    } catch (e) { $('#hataBeylik').textContent = e.message; }
  });
}
