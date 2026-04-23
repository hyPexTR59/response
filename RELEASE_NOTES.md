# MOVA Chaos Drop 1.1.2

Bu release, genel kullanim icin hazirlanan lokal Windows kurulum surumudur.

## Indirme

Release asset olarak yuklenecek dosya:

```text
MOVA-Chaos-Drop-Setup-1.1.2.exe
```

SHA256:

```text
5731E308E50D051199236D2A530EA4B47883EAA729E3E32949790ACB0E9578EF
```

## One Cikanlar

- Ngrok, VDS, Firebase login/lisans gerektirmeyen lokal calisma modeli.
- Kick yetkilendirmesi varsayilan tarayicida acilir.
- Chatrooms ID ile Kick chat yerelde dinlenir.
- Chatrooms ID alani icin `Otomatik Bul` ve `Dogrula` akisi eklendi.
- OBS URL:

```text
http://localhost:3010/overlay-v2.html
```

- Uygulama ikonu, kurulum paketi ve gorev cubugu ikonu MOVA logosu ile paketlendi.
- Ses ac/kapat ve ses seviyesi ayarlari panele eklendi.
- Sure dolunca overlay temizlenme davranisi duzeltildi.
- Masaustu paneli tek ekrana daha iyi sigacak sekilde sikilastirildi.

## Kurulum

1. Eski surum kuruluysa kaldir.
2. Eski masaustu kisayolunu sil.
3. `MOVA-Chaos-Drop-Setup-1.1.2.exe` dosyasini calistir.
4. Uygulamada Kick yetkisi ver.
5. Once `Otomatik Bul` secenegini dene, gerekirse Chatrooms ID'yi manuel girip `Dogrula`.
6. `Guncelle` butonuna bas.
7. OBS Browser Source'a overlay URL'ini ekle.

## Bilinen Not

Windows eski kisayol ikonunu cache'leyebilir. Eski ikon gorunurse eski kisayolu silip yeni kurulumla olusan kisayolu kullanmak yeterlidir.
