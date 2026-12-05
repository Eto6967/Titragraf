# Titragraf: részletes leírás

Tartalom: [Funkciók](#funkciók) · [Hogyan számol](#hogyan-számol) · [Teljesítmény régi gépeken](#teljesítmény-régi-gépeken) · [Ismert korlátok](#ismert-korlátok) · [Hibaelhárítás](#hibaelhárítás) · [A forráskód felépítése](#a-forráskód-felépítése)

## Funkciók

<br>

- **Excel-fájl (.xlsx) beolvasása:** az „Excel / CSV megnyitása” gombbal vagy az ablakba húzva. A program a cellák értékét olvassa (a képletek gyorsítótárazott eredményét is), a negatív és pozitív értékeket (mV) is, és a szövegként tárolt számot is (`−12,5`, `1 234,5`). Ha a fájlban csak egyetlen számoszlop van, vagyis csak a mért jelek, a fogyást a sorrendből állítja elő (0, 1, 2 …), a lépésköz a beolvasó ablak szorzójában adható meg (pl. 0,5). Ha a mért jelek között negatív érték van, a típust magától potenciometriára (mV) állítja. Több munkalapnál a beolvasó ablakban választható, melyik kell. Ugyanez az egyoszlopos beolvasás a CSV/TXT fájlokra is igaz
- **F1, F2, F3 feliratok:** a diagramon az ekvivalenciapont fogyása a görbe sorszámát viseli: az 1. görbe F1, a 2. F2, a 3. F3 (egyetlen görbénél csak F). Az összehasonlító táblázat is ezt használja. A mentési ablakban az előtag átírható, a {n} jelenti a sorszámot (pl. „Ve = ” szám nélkül)
- **Derivált kiválasztása (potenciometria):** a jobb oldali panelen megadható, hogy az ekvivalenciapontot a 2. derivált nullpontjából vagy az 1. derivált maximumából számolja. Ez adja a nagy eredménykártyát, a görbén a jelölést és feliratot, valamint a „jel az ekvivalenciapontban” értéket. Mindkét derivált értéke lent továbbra is látszik. A választás mérésenként megmarad a projektfájlban
- **Testreszabható diagrammentés:** a „Diagram mentése (PNG)” gomb egy ablakot nyit élő előnézettel. Átírható a cím, a tengelyfeliratok és a görbék neve, színe, az ekvivalenciapont felirata (előtag, tizedesjegyek). Beállítható a jelmagyarázat helye, a rács, a mérési pontok, a kitöltés, az ekvivalenciapont vonala, felirata és jelölő köre, az illesztett egyenesek, a tengelyek tartománya, a képméret, a betűméret, a vonalvastagság és a háttér (fehér, átlátszó, sötét). Több görbénél eltérő vonalstílus is kérhető fekete-fehér nyomtatáshoz; ilyenkor a jelmagyarázatban is a görbe szaggatási mintája látszik. Az ekvivalenciapont-feliratokat és a diagramon belüli jelmagyarázatot az előnézeten egérrel (vagy ujjal) odébb lehet húzni; a „Húzott elemek visszaállítása” gomb visszateszi őket. Az ekvivalenciapont felirata legördülőből a vonal tetejére, a görbén lévő jelölő kör mellé, vagy automatikusan szabad helyre kerülhet (ilyenkor a program a kirajzolt kép alapján keres olyan helyet, ahol nem takarja a görbét, és vonal köti a ponthoz; húzás után is vonal mutatja, melyik ponthoz tartozik); a felirat elején a görbe vonalmintája (szín és szaggatás) látszik, a színek átállítása pedig a vonalra, körre és feliratra is átmegy. A stílusbeállításokat a program megjegyzi
- **Több mérés egy diagramon:** a bal oldali listában kipipált, azonos mértékegységű mérések közös diagramon látszanak. Az „Azonos típusúak együtt” gomb egy kattintással kijelöli az összes olyat, mint a kiválasztott, a „Csak a kijelölt” gomb csak azt mutatja. A más mértékegységű mérések halványan látszanak a listában. Két vagy több görbénél a diagram alatt táblázat mutatja az ekvivalenciapontokat, az átlagot, a szórást (n−1) és az egyes mérések eltérését az átlagtól, ez párhuzamos méréseknél hasznos
- **Előre kitöltött fogyás:** az „Új mérés…” ablakban megadható, hány adatod van és mekkora a lépésköz (alapból 1). 50 adatnál a fogyás 0-tól 50-ig kitöltődik (51 sor), csak a mért jeleket kell beírni. Az Adatok fül tetején lévő „Kitöltés” sorral utólag is átállítható a darabszám és a lépésköz, a már beírt jelek a helyükön maradnak
- **Saját adatbevitel, Excel nélkül:** az „Új mérés…” gombbal mérés jön létre, az adatokat az „Adatok” fül szerkeszthető táblázatába kell beírni (Tab: jobbra, Enter: lefelé, Esc: visszavonja a cellát, × : sor törlése). Excelből, LibreOffice-ból vagy szövegfájlból másolt táblázat is beilleszthető (Ctrl+V), a fejlécsort a program kihagyja. A kiértékelés gépelés közben élőben frissül
- **Testreszabható nevek és mértékegységek:** a fogyás alapból „Fogyás (cm³)”, de a neve és a mértékegysége is átírható (pl. „Fogyott NaOH (mL)”). Ugyanígy a mért jel neve és mértékegysége (mS, µS, mS/cm, mV, pH, vagy bármi más). A listából választhatsz, de szabadon be is gépelhetsz (a `cm3` magától `cm³` lesz, az `uS` `µS`). Minden felirat követi: diagram, táblázat, eredmények, CSV-export. A program nem számol át egységet, az egység csak felirat
- Mérési adatok beolvasása CSV / TXT fájlból: elválasztó, tizedesvessző és kódolás (UTF-8, UTF-16, Windows-1250) automatikus felismerése, oszlopválasztó párbeszéddel és előnézettel
- Több mérés egy diagramon (azonos fogyás- és jelegységűek átfedve), zoom (húzás), visszaállítás (dupla kattintás)
- **Konduktometria:** két egyenes illesztése, metszéspontjuk az ekvivalenciapont. A töréspontot a program automatikusan keresi, de a szakaszok kézzel is megadhatók. Hígítási és hőmérséklet-korrekció.
- **Potenciometria (mV vagy pH):** 1. és 2. derivált, ekvivalenciapont mindkettőből, a jel értéke az ekvivalenciapontban
- **Gran-módszer** pH-adatokból (sav és lúg ág)
- Simítás (Savitzky–Golay, 5/7/9 pont)
- Mentés: projekt (`.titragraf`), diagram PNG-ként, adatok és eredmények CSV-ként (magyar Excelhez: `;` elválasztó, tizedesvessző)
- **Részletes mérésválasztó:** az „Új mérés…” ablakban a mérés típusát kártyákról választod (rövid leírással), megadod a mérőeszközt és a mért mennyiséget (gyorsgombok: mS, µS, mS/cm, µS/cm, illetve pH, mV), és kitöltheted a titrálás részleteit: a titrálás fajtáját, a mintát és a mérőoldatot koncentrációval, a minta térfogatát és egy megjegyzést. A minta térfogata a kiindulási térfogatba kerül (hígítási korrekció, Gran-módszer). Minden más csak leírás: a projektfájlba és a CSV-be kerül, és a jobb oldali panelen („A mérés adatai”) később is átírható.
- **Nagyítás:** az eszköztáron legördülő listából állítható 25 és 300 % között (25, 50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300 %), gyorsbillentyűk: `Ctrl` és `+` / `−`, `Ctrl` és `0` az alaphelyzethez, vagy `Ctrl` és görgő. A beállítás megmarad újraindításkor. Nagy nagyításnál az oszlopok egymás alá rendeződnek, az ablakok görgethetők. A legördülő lista (a téma választó mellett) az asztali programban és böngészőben is megjelenik. Az asztali program a webnézet valódi nagyítását használja (a diagram is éles marad), a billentyűk és a `Ctrl` + görgő is csak ott nagyítanak. Böngészőben a lista CSS-nagyítást állít, a `Ctrl` és `+` / `−` a böngésző saját nagyítása marad.
- **Több téma:** az eszköztáron legördülő listából választható: automatikus (a rendszer szerint), világos, sötét, két nagy kontrasztú (fekete fehéren, sárga feketén) és szépia. Ha egy régi vagy kopott kijelzőn az egyik nem látszik jól, próbálj másikat. A választás megmarad újraindításkor.
- **Munkamenet-helyreállítás:** a program a háttérben folyamatosan (legfeljebb ~1 másodpercnyi késéssel) elmenti, hol tartasz: a méréseket az adataikkal és beállításaikkal, a kijelölt mérést, a megnyitott fület és a nézetbeállításokat. Ha bezárod a programot, összeomlik, vagy a gép újraindul (áramszünet, lefagyás), induláskor ugyanoda tér vissza, és szól is erről. A mentés az alkalmazás adatmappájában van (Windowson `%APPDATA%\hu.titragraf.app\munkamenet.json`), ideiglenes fájlba írva, lemezre szinkronizálva és átnevezve, így áramszünet közben sem sérül. Ez nem helyettesíti a „Projekt mentése” gombot: a projektfájl a végleges, megosztható mentés. Tiszta lappal úgy indulhatsz, ha kitörlöd az összes mérést. A kurzor helye a táblázatban és a nagyítási ablak állapota nem kerül bele.
- Billentyűparancsok: `Ctrl+O` megnyitás, `Ctrl+S` projekt mentése
- Beépített példamérések (a bal oldali listában a „Példamérések betöltése" gomb), és két példafájl az `examples/` mappában

## Hogyan számol

- **Hígítási korrekció:** κ·(V₀+V)/V₀. Csak akkor hat, ha megadod a kiindulási térfogatot (V₀), a fogyással azonos egységben. A beépített példán a korrekció nélküli metszéspont 9,73 cm³, korrekcióval 10,00 cm³, vagyis nagyobb hígulásnál (híg titrálószer) számít.
- **Két derivált módszer:** az „1. derivált maximuma" a legnagyobb meredekségű intervallum közepe, ezért pontossága legfeljebb a lépésköz fele. A „2. derivált nullpontja" interpolált, ezért finomabb. Durva lépésközű mérésnél a második megbízhatóbb. (A parabolás csúcsfinomítás és a 2. derivált nullpontja algebrailag ugyanaz, ezért az 1. deriváltat szándékosan nem finomítom.)
- **Gran:** erős sav–erős bázis rendszerre való (F = (V₀+V)·10^(−pH) a sav ágon). Gyenge savnál az egyenes szakasz más, ott kézzel válaszd ki a szakaszt. Zajos adatnál érzékeny: a példafájlon (σ = 0,01 pH) 10,07 mL jön ki a valódi 10,00 helyett.
- **Konduktometria:** az automatikus töréspont két közös pontú egyenest illeszt a legkisebb négyzetes hibával. Erős sav–erős bázisnál (V alakú görbe) jól működik. Gyenge savnál, ahol a görbe a végpont körül lekerekített, add meg kézzel a két egyenes szakaszát.
- **Egységek:** a program nem alakít át egységet, a megadott mértékegység csak felirat. Ha a fájlban µL van, de cm³-t szeretnél, a beolvasó ablakban add meg az átváltási szorzót (0,001). A V₀ és a szakaszhatárok mindig a fogyás egységében értendők.
- **Gran:** akkor jelenik meg, ha a potenciometriás mérés mértékegysége `pH` (üres egységnél a jel neve).
- Az Excel-beolvasó az első számadatot tartalmazó sortól olvas, a fölötte lévő utolsó szöveges sort fejlécnek veszi. Régi bináris `.xls` fájlt nem olvas (mentsd `.xlsx`-ként), jelszóval védett fájlt sem. Dátumként formázott cellát számként olvas. Egyoszlopos, tizedesvesszős CSV-t a program kétoszlopos, pontos tizedesjegyűnek nézheti; ilyenkor a beolvasó ablak előnézete mutatja, és a „Fogyás oszlopa” legördülővel javítható, vagy használd inkább az `.xlsx`-et.

## Teljesítmény régi gépeken

- Tauri: a rendszer saját webnézetét használja (nincs beágyazott Chromium, mint az Electronban)
- Keretrendszer nélküli felület, a grafikon uPlot (canvas, kb. 50 KB)
- Nincs webfont, elmosás vagy animáció, csak rendszerfontok; az egyetlen árnyék a párbeszédablaké (statikus). A letisztult, lekerekített megjelenés CSS-változókkal készül, a témák (világos/sötét) a `src/style.css` elején állíthatók
- Az automatikus töréspont-keresés O(n) (prefixösszegek), a kiértékelés gyorsítótárazott, a felület egy képkockába összevonva frissül
- A fájlkezelő és a mentő modul dinamikusan töltődik, a Rust release-profil méretre és gyors indulásra van állítva (`lto`, `opt-level = "s"`, `strip`)

Nem mértem a memóriahasználatot vagy az indulási időt. Érdemes a saját legrégebbi gépeden megnézni a Feladatkezelőben (vagy `htop`-pal).

## Ismert korlátok

- **Windows 7 és 8:** a program a Microsoft WebView2-re épül, amelynek támogatása ezeken a rendszereken a WebView2 régi verzióitól függ. Windows 10-en és 11-en nincs gond.
- Nincs angol felület, a feliratok magyarok.
- **Mentés:** a program a háttérben automatikusan ment, és újraindításkor visszaállítja a munkamenetet, de ez nem helyettesíti a projektfájlt. A végleges mentés a `Ctrl+S`. A kurzor helye a táblázatban és a nagyítási ablak állapota nem áll vissza.
- Mentetlen változásoknál az ablak bezárása nem figyelmeztet (a projekt megnyitása igen). Bezáráskor az utolsó körülbelül 1 másodpercnyi módosítás elveszhet.
- Az Adatok fül legfeljebb 3000 sort rajzol ki és szerkeszt; titrálási görbénél ez bőven elég.

## Hibaelhárítás

- *`npm run tauri dev` hibával áll le a Rust fordításnál:* nézd meg, hogy a Tauri előfeltételei telepítve vannak-e, és indíts új terminált a telepítés után.
- *Az ékezetek tönkremennek a beolvasott fájlban:* a program UTF-8-at és Windows-1250-et ismer fel. Más kódolásnál mentsd újra a fájlt UTF-8-ként.
- *„nem találtam benne két számoszlopot":* a fájlban legalább két, számokat tartalmazó oszlopnak kell lennie, legalább két sorban.
- *A SmartScreen vagy a vírusirtó szól telepítéskor:* a telepítő nincs kódaláírva. Ellenőrizd az összeget a README-ben leírt módon.
- *Nem állt vissza az előző munkamenet:* az automatikus mentés fájlja (`%APPDATA%\hu.titragraf.app\munkamenet.json`) hiányzik vagy sérült. Ilyenkor a program tiszta lappal indul. A fontos munkát mentsd projektfájlba is.

## A forráskód felépítése

```
src/core/       számítási mag, nincs benne DOM
  parse.ts        fájlbeolvasás (kódolás, elválasztó, tizedesjel, cellarácsból táblázat, egyoszlopos adat)
  xlsx.ts         .xlsx olvasó (fflate + kis XML-elemző, DOM nélkül)
  numeric.ts      regresszió (prefixösszegekkel), simítás, derivált, csúcskeresés
  analysis.ts     korrekciók, metszéspont, derivált- és Gran-módszer
  project.ts      projektfájl (2-es verzió, a régi 1-es is megnyílik), CSV-export
  session.ts      munkamenet sorosítása az automatikus mentéshez (DOM nélkül, tesztelve)
  edit.ts         táblázatszerkesztés: cellák, sorok, beillesztés (DOM nélkül, tesztelve)
  demo.ts         beépített példamérések
src/ui/         felület
  app.ts          állapot, lista, fülek, kiértékelő panel
  chart.ts        uPlot burkoló, ekvivalenciapont-jelölők
  exportChart.ts  a diagram újrarajzolása képként a megadott beállításokkal
  exportDialog.ts a „Diagram mentése” ablak
  dataGrid.ts     az „Adatok” fül szerkeszthető táblázata
  newDialog.ts    „Új mérés” párbeszéd
  importDialog.ts beolvasási párbeszéd
  axes.ts         név- és mértékegység-javaslatok, típusváltáskor az alapértékek
  io.ts           fájlnyitás/-mentés, fájl behúzása az ablakba (Tauri vagy böngésző)
  autosave.ts     automatikus mentés és időzítése (Tauri: adatmappa, böngésző: localStorage)
src-tauri/      Rust oldal: ablak, párbeszédek, kis fájlparancsok (olvasás, írás, automatikus mentés)
tests/          Node tesztek
examples/       példamérések (Windows-1250 és UTF-8)
```
