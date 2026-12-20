# Streamdeck

Een lokale Stream Deck-achtige bediening voor een Android-tablet of -telefoon en een Windows 11-pc. Het Android-apparaat opent een webpagina met grote knoppen; een kleine Python-helper voert de bijbehorende actie op de pc uit.

## Kenmerken

- Profielen voor **Algemeen**, **iRacing** en **Assetto Corsa**, met grote aanraakknoppen.
- Een grafisch **Instellingen**-scherm op Android voor labels, iconen, kleuren, hotkeys, herhaling en knop toevoegen/verwijderen.
- Zes algemene standaardknoppen voor Discord, volume, media en screenshots.
- Volume omlaag en omhoog herhalen terwijl je de knop ingedrukt houdt.
- De volumeknop toont de echte mute-status van Windows, of **Status onbekend** als die niet kan worden gelezen.
- Automatisch opnieuw verbinden met oplopende wachttijd na een netwerkonderbreking.
- Alle andere knoppen worden geblokkeerd tijdens een actie of een actieve hold.
- Koppeling met een zescijferige code die bij elke start verandert.
- Tijdelijke sessies en een vaste lijst toegestane acties.
- Geen externe Python-packages of cloudservice nodig.
- Instelbare hotkeys, websites en programma's via een lokaal configuratiebestand.
- Een ES5-achtige frontend met fallbacks voor oudere Android-browsers en WebViews.

## Benodigdheden

- Windows 11-pc met Python 3.11 of nieuwer.
- Android-tablet of -telefoon met een browser die JavaScript, JSON en `XMLHttpRequest` ondersteunt; op **GrapheneOS Android 17** is Vanadium een goede keuze.
- Beide apparaten op hetzelfde vertrouwde wifi-netwerk.

De frontend vermijdt `fetch`, async/await en andere moderne JavaScript-syntax en heeft fallbacks voor onder andere fullscreen, wake lock en CSS Grid. Dat werkt ook op nieuwere browsers zoals Vanadium en vergroot de compatibiliteit met oudere Android-browsers, maar vervangt een test op het beoogde apparaat niet.

Installeer Python via [python.org](https://www.python.org/downloads/windows/). Vink tijdens de installatie de optie aan om de `py`-launcher en Python aan `PATH` toe te voegen.

## Starten

1. Download of clone deze repository op de Windows-pc.
2. Dubbelklik op `start-windows.bat`.
3. Als Windows Firewall daarom vraagt, sta Python alleen toe op **privénetwerken**, niet op openbare netwerken.
4. Lees in het consolevenster de zescijferige koppelcode en het adres, bijvoorbeeld `http://192.168.1.20:8765`.
5. Open dat adres op de Android in dezelfde wifi en voer de koppelcode in.
6. Tik op een knop om de actie op de pc uit te voeren. Stop de helper met `Ctrl+C` in het consolevenster.
7. Tik op **Instellingen** om een gameprofiel te kiezen en de knoppen en sneltoetsen grafisch aan te passen.

De eerste start maakt een eigen configuratiebestand aan. De voorbeeldconfiguratie in de repository blijft ongewijzigd. Nieuwe installaties bevatten de profielen **Algemeen**, **iRacing** en **Assetto Corsa**; iRacing is daarbij standaard actief.

Bij een korte netwerkonderbreking blijft de pagina open en probeert hij automatisch opnieuw te verbinden. De knoppen zijn tijdens het verbinden en bij offline status geblokkeerd. Een herstart van de Python-helper maakt de oude sessie ongeldig; koppel dan opnieuw met de nieuwe code. Met **Vergrendel** wis je de sessie bewust op het apparaat.

## Handmatig starten

Vanuit de repository-map:

```bat
py -3 -m pc_helper --lan
```

Alleen vanaf de pc zelf gebruiken, zonder toegang vanaf de tablet:

```bat
py -3 -m pc_helper
```

Open dan `http://127.0.0.1:8765` op de pc. Gebruik `--port 9000` om een andere poort te kiezen en `--check` om alleen de configuratie te controleren.

## Knoppen aanpassen

### Grafisch instellen op Android

1. Koppel de telefoon of tablet en tik op **Instellingen** in hetzelfde tabblad, zodat de sessietoken mee wordt genomen.
2. Kies **Algemeen**, **iRacing** of **Assetto Corsa** in het keuzeveld **Gameprofiel**.
3. Bewerk per knop het label, icoon, kleur, de sneltoets, herhaling en eventueel de Windows-mute-status. Gebruik **Knop toevoegen** of **Verwijderen** om de layout aan te passen.
4. Tik op **Opslaan op de pc**. Het profiel wordt actief en de wijzigingen worden direct in het configuratiebestand op de pc opgeslagen. Ga daarna terug naar de Streamdeck.

Een sneltoets voer je in als `ctrl, a`, `shift, b` of één losse toets zoals `a`. De validatie op de pc controleert de toetsen en de volgorde van modifiers. De meegeleverde sim-racingwaarden zijn **startwaarden**: controleer ze in de Controls van je game en pas ze aan als jouw binding anders is.

Bestaande versie-1-configuraties blijven leesbaar. De helper zet ze in het geheugen om naar een profiel **Algemeen** en vult de voorbeeldprofielen aan; de eerste opslag via het instelscherm schrijft de nieuwe profielstructuur naar schijf. Profielen met URL- of programma-acties zijn in het grafische scherm alleen-lezen.

### Geavanceerd: config.json bewerken

Sluit de helper voordat je het bestand handmatig wijzigt. Open daarna:

```text
%LOCALAPPDATA%\ModWorx\Streamdeck\config.json
```

Wijzig de knoppen en start de helper opnieuw. `config.example.json` bevat een volledig voorbeeld met profielen. Elke knop heeft een unieke `id`, een `label`, een `icon` en een van deze kleuren: `violet`, `red`, `blue`, `green`, `amber` of `slate`.

### Ingedrukt houden herhalen

Zet optioneel `"repeat": true` op een knop. De standaardknoppen voor volume omlaag en omhoog gebruiken dit al. De actie wordt eerst direct uitgevoerd en daarna na een korte vertraging herhaald zolang de knop ingedrukt blijft. Laat de knop los om te stoppen. Gebruik dit alleen voor acties waarbij herhaling veilig is.

### Mute-status tonen

Zet optioneel `"state": "volumeMuted"` op de knop die de Windows-mediatoets `volume_mute` gebruikt. De helper leest dan via de Windows audio-interface of het standaardafspeelapparaat gedempt is. De pagina ververst deze status na een actie en daarna elke vijf seconden. Als Windows geen status kan leveren, ziet de gebruiker **Status onbekend** in plaats van een verzonnen waarde. Andere apps, zoals Discord, krijgen niet automatisch een eigen mute-status.

Oudere knoppen zonder `repeat` of `state` blijven geldig. Zet deze opties via het instelscherm of handmatig in `config.json`.

### Hotkey

```json
{
  "type": "hotkey",
  "keys": ["ctrl", "shift", "m"]
}
```

De laatste toets is de gewone toets; ervoor mogen `ctrl`, `shift`, `alt` en `win` staan. Beschikbaar zijn letters, cijfers, `f1` tot en met `f24`, `enter`, `esc`, `space`, `tab`, `backspace`, `delete`, de pijltjestoetsen, `=` en `-`, `numpad0` tot en met `numpad9`, en mediatoetsen zoals `volume_mute`, `volume_down`, `volume_up` en `media_play_pause`. De toetsen `=` en `-` gebruiken de gebruikelijke Windows US-layoutcodes; controleer ze op jouw toetsenbordindeling.

### Website

```json
{
  "type": "url",
  "url": "https://www.youtube.com"
}
```

### Programma

```json
{
  "type": "app",
  "path": "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
  "args": ["https://www.youtube.com"]
}
```

Het pad moet absoluut zijn. Argumenten zijn optioneel. De browser kan alleen knoppen uit dit lokale bestand activeren en zelf geen commando's of paden aanleveren. URL- en programma-acties zijn in het grafische instelscherm alleen-lezen; wijzig ze handmatig in `config.json`.

## Veiligheid

- De helper luistert standaard alleen op `127.0.0.1`; `--lan` is nodig voor de tablet.
- Na vijf foutieve koppelpogingen volgt een pauze van vijf minuten.
- Een geslaagde koppeling geeft een willekeurig sessietoken dat na twaalf uur verloopt.
- Het gewone deck ontvangt geen actiedetails. Het gekoppelde instelscherm ontvangt alleen knopmetadata en hotkeys; URL- en programma-acties blijven verborgen en alleen-lezen.
- Instellingen schrijven vereist een geldige sessie en accepteert geen willekeurige commando's, programma-paden of actie-objecten. Wijzigingen worden pas na validatie atomair opgeslagen.
- Host- en Origin-controles helpen verzoeken van andere websites tegen te houden.
- De verbinding gebruikt gewone HTTP en is niet versleuteld. Gebruik daarom alleen een vertrouwd privé-wifinetwerk.
- Stel **nooit port forwarding** in en maak de helper niet rechtstreeks toegankelijk via internet.

## Tests

Vanuit de repository-map:

```bat
py -3 -m unittest discover -s tests -v
py -3 -m compileall -q pc_helper tests
py -3 -m pc_helper --check
```

Met Node.js 20 of nieuwer draaien ook de frontendtests en de JavaScript-syntaxcontrole:

```bat
node --test tests/test_frontend.js tests/test_settings_frontend.js
node --check web/app.js
node --check web/settings.js
```

De GitHub Actions-workflow `.github/workflows/ci.yml` voert deze controles uit op Windows. De workflow test geen echte audiohardware, wifi-onderbrekingen of aanraakgebaren.

## Handmatige acceptatietest op Windows en Android

Voer deze test uit op de echte Windows 11-pc en je Android-telefoon of -tablet, inclusief **GrapheneOS Android 17 met Vanadium**, voordat je het paneel dagelijks gaat gebruiken:

1. Start `start-windows.bat`, open het getoonde adres op Android en koppel met de zes cijfers.
2. Tik op **Instellingen**, wissel tussen **iRacing** en **Assetto Corsa**, wijzig een label en een hotkey en tik op **Opslaan op de pc**. Ga terug en controleer dat het deck het gekozen profiel en de nieuwe knoppen toont.
3. Controleer de bindingen in de Controls van beide games. Test pit limiter, lichten, ruitenwissers en een kleine brake-bias-wijziging in een veilige oefensessie; de meegeleverde waarden zijn startwaarden en kunnen per installatie verschillen.
4. Zet het Windows-volume handmatig aan en uit via het profiel **Algemeen**. Controleer dat de volumeknop binnen ongeveer vijf seconden **Geluid aan** of **Gedempt** toont. Als **Status onbekend** blijft staan, controleer dan de helperlog en het standaardafspeelapparaat.
5. Houd volume omlaag en omhoog steeds even ingedrukt. Controleer de herhaling, laat los en controleer dat de herhaling direct stopt. Probeer tijdens een actie een andere knop; die moet geblokkeerd zijn.
6. Zet wifi op Android kort uit en weer aan. Controleer dat de pagina offline toont, geen acties uitvoert en daarna automatisch opnieuw verbindt.
7. Stop en start de helper. Controleer dat de oude sessie wordt geweigerd en dat opnieuw koppelen met de nieuwe code werkt. Controleer daarna of je opgeslagen profielen nog steeds aanwezig zijn.
8. Test vergrendelen, volledig scherm en wat er gebeurt als je de browser pauzeert en weer opent. Wake lock en volledig scherm zijn optioneel en mogen op een oude browser ontbreken.

De automatische tests zijn lokaal in een Linux-sandbox gedraaid. De echte Windows-audio, game-bindings, wifi-onderbrekingen en aanraking op jouw Android-apparaat zijn nog niet fysiek gevalideerd; voer daarvoor de bovenstaande test uit.

## Probleemoplossing

- **De tablet opent de pagina niet:** controleer hetzelfde wifi-netwerk, het IP-adres en de poort. Sta Python in Windows Firewall alleen op privénetwerken toe.
- **De koppelcode werkt niet:** de code verandert bij elke herstart. Lees de nieuwe code in het consolevenster.
- **Een knop doet niets:** controleer of de betreffende app of game de sneltoets ondersteunt en of de helper nog draait.
- **De configuratie wordt niet geladen:** voer `py -3 -m pc_helper --check` uit en lees de foutmelding.

## Projectstructuur

- `pc_helper/`: configuratie, Windows-acties, volumestatus en lokale webserver.
- `web/`: het touchvriendelijke deck en het grafische instelscherm voor de Android-browser.
- `tests/`: automatische tests voor configuratie, profielen, acties, HTTP-beveiliging en frontendgedrag.
- `.github/workflows/ci.yml`: Windows-CI voor Python, JavaScript en configuratievalidatie.
- `config.example.json`: standaardknoppen en voorbeeld van de configuratie.
- `start-windows.bat`: eenvoudig startpunt voor Windows.
