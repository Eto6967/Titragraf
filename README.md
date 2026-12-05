<p align="center">
  <img src="docs/banner.svg" alt="Titragraf" width="100%">
</p>

Titragraf konduktometriás és potenciometriás titrálási görbék kiértékelésére szolgáló Windows-program. Beolvasott vagy beírt mérésekből meghatározza az ekvivalenciapontot, kirajzolja a görbét, és exportálja az eredményt.

[![Építés](https://github.com/Eto6967/Titragraf/actions/workflows/build.yml/badge.svg)](https://github.com/Eto6967/Titragraf/actions/workflows/build.yml)
[![Kiadás](https://img.shields.io/github/v/release/Eto6967/Titragraf?label=kiad%C3%A1s)](https://github.com/Eto6967/Titragraf/releases/latest)

## Letöltés

**[Titragraf-Setup.exe](https://github.com/Eto6967/Titragraf/releases/latest/download/Titragraf-Setup.exe)** (Windows 10 és 11)

Az offline telepítő a Windows webnézetét (WebView2) is tartalmazza, ezért internet nélkül is telepíthető, és más programra nincs szükség. A korábbi kiadások a [Releases](https://github.com/Eto6967/Titragraf/releases) oldalon találhatók.

A telepítő nincs kódaláírva, ezért a Windows SmartScreen figyelmeztethet. Ilyenkor a **További információ**, majd a **Futtatás mégis** gombbal indítható.

## Funkciók

- **Konduktometria:** két egyenes illesztése, a metszéspont az ekvivalenciapont. A szakaszok automatikusan vagy kézzel választhatók, hígítási és hőmérséklet-korrekcióval.
- **Potenciometria (mV, pH):** 1. és 2. derivált, ekvivalenciapont, Gran-módszer pH-adatokból.
- **Adatbevitel:** `.xlsx`, CSV és szöveges fájlok beolvasása, vagy kézi bevitel táblázatban.
- **Több mérés** egy diagramon, párhuzamos méréseknél átlaggal és szórással.
- **Export:** projektfájl (`.titragraf`), diagram PNG-ként, adatok és eredmények CSV-ként.
- **Automatikus mentés:** bezárás, összeomlás vagy újraindulás után a program ugyanonnan folytatja.

A teljes leírás: [docs/reszletek.md](docs/reszletek.md).

## Használat

1. Új mérés létrehozása (`Ctrl+N`), vagy fájl megnyitása (`Ctrl+O`, illetve behúzás az ablakba).
2. A kiértékelés automatikus. A jobb oldali panelen állítható a simítás, a korrekciók, a szakaszok és a derivált módszere.
3. Mentés: projekt (`Ctrl+S`), diagram (PNG), adatok (CSV).

## Ellenőrzés

A telepítőt a GitHub Actions építi a nyilvános forráskódból. Minden kiadáshoz tartozik egy `SHA256SUMS.txt` fájl és a telepítő [VirusTotal](https://www.virustotal.com)-elemzése (a link a kiadás leírásában van). A letöltött fájl összege PowerShellben:

```powershell
Get-FileHash .\Titragraf-Setup.exe -Algorithm SHA256
```

Az eredménynek egyeznie kell a `SHA256SUMS.txt` tartalmával. Mivel a telepítő nincs aláírva, egy-két kevésbé ismert vírusirtó motor téves találatot adhat. Ilyenkor az összeg egyezése és a nagy gyártók eredménye az irányadó.

A program nem használ hálózatot, és csak azokat a fájlokat éri el, amelyeket a felhasználó kiválaszt.

## Fejlesztés

A telepítőt nem kell a saját gépeden építeni. Minden feltöltés a `main` ágra elindítja az építést a GitHubon (`.github/workflows/build.yml`), és frissíti a **Legújabb telepítő** kiadást. Verziózott kiadáshoz címke kell:

```bash
git tag v0.6.1
git push origin v0.6.1
```

A VirusTotal-szkenneléshez a repó Settings, Secrets and variables, Actions oldalán kell egy `VT_API_KEY` nevű titok (a virustotal.com API-kulcsa). Nélküle a szkennelés kimarad.

Helyi fejlesztéshez Node.js 22, Rust és a [Tauri előfeltételei](https://v2.tauri.app/start/prerequisites/) szükségesek:

```bash
npm install
npm run tauri dev    # fejlesztői ablak
npm test             # tesztek
npm run dev          # csak a felület, böngészőben (localhost:1420)
```

Technológia: Tauri 2 (Rust), TypeScript, uPlot.
