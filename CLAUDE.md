# Trivian — kontekst projekta

Trivian (Rivian + trivia) je projekat za Rivian & RV Tech hakaton (tim od 5 studenata ETF-a, Beograd).
Odgovaraj na srpskom (latinica), kod i komentari u kodu mogu na engleskom.

## Šta pravimo
Voditelj kviza u kolima. Na ekranu u kolima prikazuje se pitanje sa 4 ponuđena
odgovora (kao Kahoot), svi imaju 5 s da razmisle, zatim posle "3, 2, 1, pokaži!"
svako podiže 1, 2, 3 ili 4 prsta. Fisheye kamera u kabini prepoznaje odgovor
svake osobe po sedištu, AI voditelj vodi igru glasom.

- "Nema odgovora": ruka nije dignuta, pesnica, otvoren dlan (5), bilo šta drugo.
- Vozač: dok vozilo ide, njegova ruka se IGNORIŠE (bezbednost). U demu prekidač
  "vožnja / parkirano".
- Organizatori dostavljaju bazu pitanja.

## Hakaton — pravila i ocenjivanje
- 36 h (24 h online + 12 h onsite), finalna prezentacija 5 min sa demom.
- PoC radi na PC-ju, ali mora da poštuje ograničenja embedded hardvera.
  Preporučen C++, dozvoljeni Python, PyTorch, OpenCV, YOLO.
- Kriterijumi: (1) tačnost na NJIHOVOM datasetu (malo FP/FN, kroz scenarije i
  osvetljenja), (2) inovativnost, (3) real-time: latencija po frejmu p50/p95/p99
  uz naveden hardver, memorija, veličina modela, (4) tržišna vrednost i ROI.
- IP rešenja pripada organizatoru.

## Dataset i kamera
- Jedna fisheye kamera u kabini (R1 SVS), montirana kod retrovizora:
  1920x1536, 30 fps, FOV 180° H / 130° V. Vidi vozača, suvozača i zadnja sedišta.
- Postojeći dataset: 116 klipova po 30 s (MP4), vozilo stoji, simulirani
  scenariji. Nema anotacija. Nema IR/noćnih snimaka (samo tamni RGB).
- Organizatori snimaju dodatne scenarije za kviz (runde sa unapred zadatim
  odgovorima po sedištu = ground truth).
- Pomoćna skripta za pregled dataseta: rivian_dataset_overview.py
  (kontakt-slike na svake 3 s, stats.csv).

## Arhitektura
1. Osobe i sedišta: YOLO-pose (nano) + praćenje (ByteTrack) + zone sedišta
   (poligoni na slici, kamera je fiksna). Dignuta ruka = zglob iznad ramena.
2. Broj prstiju: isečak šake iz PUNE rezolucije oko zgloba -> dva mišljenja:
   a) HaGRID gest detektor YOLOv10n (models/YOLOv10n_gestures.pt)
      mapiranje: one=1, two_up/two_up_inverted/peace/peace_inverted=2,
      three/three2/three3=3, four=4; fist, palm, stop, ostalo = nema odgovora
   b) brojanje ispruženih prstiju iz 21 tačke šake (MediaPipe Hands)
   Neslaganje -> niža pouzdanost.
3. Glasanje kroz vreme: prozor odgovora 1-1.5 s (30-45 frejmova), većina po
   osobi, prag ~60%; računa se poslednji stabilan odgovor; inače "nisam siguran".
4. Igra i voditelj: stanja (uvod -> pitanje + TTS -> 5 s razmišljanje ->
   "Pokaži!" prozor -> otkrivanje sa isečcima šaka -> bodovi -> sledeće),
   bodovi prate OSOBU (track), ne sedište.
5. Ekran u kolima: Kahoot izgled (4 polja 1-4, tajmer, ikonice sedišta) +
   "ispod haube" prikaz (skeleti, zone, isečci) za pitch.

Modeli šaka rade SAMO u prozoru za odgovor i SAMO za dignute ruke (štedi latenciju).

## JSON interfejs percepcija -> igra (WebSocket, po obrađenom frejmu)
Ne menjati bez dogovora tima.
```json
{"t": 12.43,
 "phase": "answer_window",
 "seats": {
   "front_left":  {"occupied": true, "driver": true, "hand_raised": false, "answer": null, "conf": 0.0},
   "front_right": {"occupied": true, "hand_raised": true, "answer": 3, "conf": 0.92},
   "rear_left":   {"occupied": true, "hand_raised": true, "answer": 2, "conf": 0.71},
   "rear_middle": {"occupied": false},
   "rear_right":  {"occupied": true, "hand_raised": false, "answer": null, "conf": 0.0}}}
```
`phase` je trenutno stanje igre (igra ga šalje percepciji, percepcija ga vraća).

## Okruženje (laptop)
- Lenovo LOQ, NVIDIA GPU, Fedora KDE.
- HaGRID repo: ~/Documents/hagrid (venv, Python 3.11, ultralytics).
- Folder projekta: ~/Documents/trivian
- Test skripta: hagrid_fisheye_test.py (gest + pose na videu ili `cam` za web kameru,
  ispisuje latenciju p50/p95/p99).

## Principi rada
- Prvo cela vertikala na jednom klipu (kamera -> JSON -> igra -> ekran), pa tek
  onda tačnost i lepota.
- Metrike od početka: matrica konfuzije (1,2,3,4,nema) po sedištu (napred/pozadi)
  i svetlu (dan/mrak), lažni odgovori bez dignute ruke, 0 prihvaćenih odgovora
  vozača u vožnji, latencija p50/p95.
- Train/val/test podela PO KLIPOVIMA, ne po frejmovima.
- Licence: HaGRID je CC BY-SA 4.0 (ok). DMD je CC BY-NC-ND (izbegavati u finalnom modelu).
