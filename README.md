# MOVA Chaos Drop

MOVA Chaos Drop, Kick chat komutlarini yerel olarak dinleyip OBS uzerinde parachute/chaos drop overlay calistiran Windows masaustu uygulamasidir.

Bu surum genel MOVA Chaos Drop kullanimina uygun lokal Windows buildidir. Firebase login, lisans sistemi, ngrok, VDS veya ek bir tunel programi olmadan yerelde calisir.

## Indirme

Resmi indirme akisi su sekildedir:

1. Web sitesi uzerindeki `/download` sayfasina gir.
2. Oradaki ana indir butonundan veya GitHub Releases sayfasindan kurulum dosyasini al.

Guncel Windows kurulum dosyasi:

```text
MOVA-Chaos-Drop-Setup-1.1.2.exe
```

Dosya dogrulama icin SHA256:

```text
5731E308E50D051199236D2A530EA4B47883EAA729E3E32949790ACB0E9578EF
```

## Kurulum

1. `MOVA-Chaos-Drop-Setup-1.1.2.exe` dosyasini calistir.
2. Kurulum tamamlaninca masaustundeki `MOVA Chaos Drop` kisayolunu ac.
3. Panelde `Kick Yetkisi Ver` butonuna basarak Kick hesabina varsayilan tarayicidan izin ver.
4. Panelde `Kick Chatrooms ID` alaninda once `Otomatik Bul` secenegini dene.
5. Otomatik cozum basarisiz olursa ID'yi manuel gir ve `Dogrula` ile kontrol et.
6. `Guncelle` ile ayarlari uygula.
7. OBS Browser Source icin su adresi kullan:

```text
http://localhost:3010/overlay-v2.html
```

## Ozellikler

- Tamamen lokal calisir.
- Kick Chatrooms V2 websocket ile `!atla` komutunu dinler.
- Kick login sonrasi Chatrooms ID'yi otomatik bulmayi dener, gerekirse manuel girise duser.
- OBS icin yerel overlay URL uretir.
- Tema secimi, test spawn, target pozisyonu ve ses ayarlari panelden yonetilir.
- Puan alan kullanicilari istege bagli olarak Kick chat'e yazabilir.
- Simge durumuna kucultme ve lokal servis otomasyonu masaustu uygulamasi icindedir.

## Notlar

- Chatrooms ID hataliysa baglanti acik gorunebilir ancak mesaj gelmez.
- Puan mesajini chat'e yazma ozelligi Kick `chat:write` izni gerektirir.
- Sadece komut dinleme ve overlay tetikleme icin public webhook veya ngrok gerekmez.

## Gelistirme

```powershell
npm install
npm run check
npm run build
npm run setup
```

Kurulum paketi `release-v4-setup` klasorune uretilir.
