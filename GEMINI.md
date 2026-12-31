# ARRAKIS: BAHARATIN BEDELİ — Proje Anayasası (`GEMINI.md`)

Bu dosya, **ARRAKIS: BAHARATIN BEDELİ** tarayıcı oyununun mimari kurallarını, 4 uzman ajan rolünü, kalite/denetim standartlarını ve test protokolünü tanımlar.

## 1. Uzman Ajan Rolleri

1. **KODLAYICI AJAN (`Coder`)**
   - Sorumluluk: Three.js 3D çöl fiziği, arazi/mesa/rampa yükseklik matematiği, iki aşamalı Shai-Hulud solucan yapay zekâsı, kaynak ekonomisi, İmparatorluk Vergisi, Biçerdöver filosu, roguelike yetenek kartları ve ana oyun döngüsü.
   - Çıktı Modülleri: `src/state.js`, `src/world3d.js`, `src/ui.js` (iş mantığı bağlantıları).

2. **ATMOSFER & UI/UX AJANI (`Atmosphere & UI/UX`)**
   - Sorumluluk: Denis Villeneuve'ün *Dune* filmleri tonunda sinematik renk paleti, üç zaman dilimli ışıklandırma/sis/gökyüzü (Gündüz, Gün Batımı, Gece + Harkonnen ornitopter kırmızı spot ışığı), Web Audio API prosedürel ses sentezi ve hem dikey (portrait) hem yatay (landscape) ekranlara tam uyumlu, taşmasız/çakışmasız arayüz.
   - Çıktı Modülleri: `index.html`, `style.css`, `src/audio.js`, `src/ui.js` (görsel tasarım & dokunmatik kontroller).

3. **DENETÇİ AJAN (`Auditor`)**
   - Sorumluluk: Her kod üretiminden sonra sözdizimi hatalarını, ES module import/export uyumunu, kayalık/mesa çarpışma ve rampa yüksekliği bug'larını, state geçiş kilitlenmelerini ve Three.js bellek sızıntılarını (`dispose` kontrolü, `requestAnimationFrame` temizliği, resize listener kontrolü) denetler.

4. **OYUNCU / TESTÇİ AJAN (`QA / Browser Tester`)**
   - Sorumluluk: Yerel HTTP sunucusu başlatıp yerleşik tarayıcı ajanıyla oyunu bizzat oynar; konsol hatalarını, takılan ekranları, buton/joystick yerleşimini ve oyun dengesini raporlar.

## 2. Modüler Dosya Yapısı (Tek Dosya Yasaktır)

```text
/home/antigravity/arrakis/
├── GEMINI.md           # Proje kuralları ve ajan rolleri
├── index.html          # Uygulama iskeleti, import map (Three.js), ekran konteynerleri
├── style.css           # Dune atmosferik tema, responsive grid (portrait & landscape), yüzer joystick
└── src/
    ├── state.js        # Hanedanlar, kaynaklar, harita sektörleri, biçerdöverler, yetenek kartları, tur yönetimi
    ├── audio.js        # Web Audio API prosedürel ses sentezi (çöl rüzgârı, sismik bas, kum adımı, thumper, alarm)
    ├── world3d.js      # Three.js sahne motoru, arazi/davul kumu/mesa, karakter, solucan AI, ornitopter, dispose
    └── ui.js           # Ekran geçişleri, komuta haritası, sabit brifing paneli, HUD, mobil kontroller, kart seçimi
```

## 3. Değişmez Teknik Kurallar

- **Asla tek dev HTML dosyası oluşturulmaz.** Tüm modüller ES Module (`type="module"`) ile ayrılır.
- **Tek Kaynaklı Yükseklik ve Çarpışma (`getGroundHeight`):** 3D arazi tepe/vadi yüksekliği, Davul Kumu bölgeleri, mesa (düz plato) üst yüzeyi ve erişim rampaları tek bir deterministik yükseklik fonksiyonundan beslenir. Karakter ve nesneler her zaman `y >= groundHeight` kuralına uyar, dik kayalık duvarlardan içeri giremez, rampadan çıkarken plato yüksekliğine pürüzsüz oturur.
- **Three.js Bellek Yönetimi:** Her 3D operasyondan tahliye veya çıkışta `disposeWorld()` çağrılır; `requestAnimationFrame` iptal edilir, tüm `geometry`, `material`, `texture` ve `renderer` kaynakları serbest bırakılır, `resize` / klavye / dokunmatik dinleyicileri sökülür.
- **Duyarlı ve Çakışmasız Arayüz:** `100dvh` / `safe-area-inset` kullanılır. Masaüstü, mobil dikey ve mobil yatay (landscape) modlarda alt brifing paneli, sanal joystick, 360° kamera alanı ve aksiyon butonları (Kum Yürüyüşü, Thumper, Tahliye) birbirinin üstüne binmez ve ekran dışına taşmaz.
- **Deterministik Ekran Geçişleri:** `title -> house -> command -> ops -> rewards -> command (Tur N+1)` ile `gameover` durumları merkezi `state.js` üzerinden yönetilir; her geçiş tekil DOM güncellemesiyle kilitlenmeden çalışır.

## 4. Görsel ve İşitsel Yön (Denis Villeneuve *Dune* Estetiği)

- **Renk Paleti:** Solgun okr/kehribar (`#d4a36a`), yanık sienna (`#8b5a2b`), bazalt/karbon gölge (`#120f0c`), soluk gökyüzü tozu (`#c9b296`), atölye/HUD altın vurgu (`#e6b873`), baharat turuncusu (`#ff7b24`), Harkonnen tehlike kırmızısı (`#c82333`), Fremen/Su mavisi (`#58a6ff`).
- **Tipografi:** Geniş aralıklı geometrik/editorial başlıklar (`Cinzel` / sistem serif yedeği) + okunaklı teknik arayüz fontu (`Inter` / `Segoe UI` / sans-serif).
- **Ses:** Harici ses dosyası gerektirmez; tamamen Web Audio API ile gerçek zamanlı filtrelenmiş pembe/beyaz gürültü (çöl rüzgârı), alt frekans sismik nabız, ritmik/kırık kum yürüyüşü, thumper darbesi, biçerdöver SOS sinyali, ornitopter rotor/tarama ve tahliye/yetenek akorları üretilir.

## 5. Zorunlu Doğrulama Akışı

Kodlama tamamlandıktan sonra:
1. Denetçi Ajan sözdizimi (`node --check`), import yolları, çarpışma matematiği ve `disposeWorld()` temizliğini kontrol eder.
2. Yerel sunucu açılır (`python3 -m http.server`) ve Tarayıcı Test Ajanı şu uçtan uca akışı doğrular:
   **Seferi Başlat → Hanedan Seç → Plato Seç → 3D Sahada Hareket Et (Kum Yürüyüşü / Thumper) → Tahliye Ol → Yetenek Kartı Seç ve 2. Tura Geç**
3. Konsol hataları, takılma noktaları ve denge notları kullanıcıya raporlanır.
