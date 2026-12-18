# Streamdeck

Een lokale Stream Deck-achtige bediening voor een Android-tablet of -telefoon en een Windows 11-pc. Het Android-apparaat opent een webpagina met grote knoppen; een kleine Python-helper voert de bijbehorende actie op de pc uit.

## Kenmerken

- Zes standaardknoppen voor Discord, volume, media en screenshots.
- Grote aanraakknoppen voor telefoon en tablet.
- Koppeling met een zescijferige code die bij elke start verandert.
- Tijdelijke sessies en een vaste lijst toegestane acties.
- Geen externe Python-packages of cloudservice nodig.
- Instelbare hotkeys, websites en programma's via een lokaal configuratiebestand.

## Benodigdheden

- Windows 11-pc met Python 3.11 of nieuwer.
- Android-tablet of -telefoon met een recente browser.
- Beide apparaten op hetzelfde vertrouwde wifi-netwerk.

Installeer Python via [python.org](https://www.python.org/downloads/windows/). Vink tijdens de installatie de optie aan om de `py`-launcher en Python aan `PATH` toe te voegen.

## Starten

1. Download of clone deze repository op de Windows-pc.
2. Dubbelklik op `start-windows.bat`.
3. Als Windows Firewall daarom vraagt, sta Python alleen toe op **privénetwerken**, niet op openbare netwerken.
4. Lees in het consolevenster de zescijferige koppelcode en het adres, bijvoorbeeld `http://192.168.1.20:8765`.
5. Open dat adres op de Android in dezelfde wifi en voer de koppelcode in.
6. Tik op een knop om de actie op de pc uit te voeren. Stop de helper met `Ctrl+C` in het consolevenster.

De eerste start maakt een eigen configuratiebestand aan. De voorbeeldconfiguratie in de repository blijft ongewijzigd.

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

Sluit de helper voordat je de configuratie wijzigt. Open daarna:

```text
%LOCALAPPDATA%\ModWorx\Streamdeck\config.json
```

Wijzig de knoppen en start de helper opnieuw. `config.example.json` bevat een volledig voorbeeld. Elke knop heeft een unieke `id`, een `label`, een `icon` en een van deze kleuren: `violet`, `red`, `blue`, `green`, `amber` of `slate`.

### Hotkey

```json
{
  "type": "hotkey",
  "keys": ["ctrl", "shift", "m"]
}
```

De laatste toets is de gewone toets; ervoor mogen `ctrl`, `shift`, `alt` en `win` staan. Beschikbaar zijn letters, cijfers, `f1` tot en met `f24`, `enter`, `esc`, `space`, `tab`, `backspace`, `delete`, de pijltjestoetsen en mediatoetsen zoals `volume_mute`, `volume_down`, `volume_up` en `media_play_pause`.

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

Het pad moet absoluut zijn. Argumenten zijn optioneel. De browser kan alleen knoppen uit dit lokale bestand activeren en zelf geen commando's of paden aanleveren.

## Veiligheid

- De helper luistert standaard alleen op `127.0.0.1`; `--lan` is nodig voor de tablet.
- Na vijf foutieve koppelpogingen volgt een pauze van vijf minuten.
- Een geslaagde koppeling geeft een willekeurig sessietoken dat na twaalf uur verloopt.
- De browser ontvangt geen actiedetails en kan geen arbitraire commando's uitvoeren.
- Host- en Origin-controles helpen verzoeken van andere websites tegen te houden.
- De verbinding gebruikt gewone HTTP en is niet versleuteld. Gebruik daarom alleen een vertrouwd privé-wifinetwerk.
- Stel **nooit port forwarding** in en maak de helper niet rechtstreeks toegankelijk via internet.

## Tests

Vanuit de repository-map:

```bat
py -3 -m unittest discover -s tests -v
py -3 -m compileall -q pc_helper tests
```

Met Node.js kan ook de JavaScript-syntax worden gecontroleerd:

```bat
node --check web/app.js
```

## Probleemoplossing

- **De tablet opent de pagina niet:** controleer hetzelfde wifi-netwerk, het IP-adres en de poort. Sta Python in Windows Firewall alleen op privénetwerken toe.
- **De koppelcode werkt niet:** de code verandert bij elke herstart. Lees de nieuwe code in het consolevenster.
- **Een knop doet niets:** controleer of de betreffende app of game de sneltoets ondersteunt en of de helper nog draait.
- **De configuratie wordt niet geladen:** voer `py -3 -m pc_helper --check` uit en lees de foutmelding.

## Projectstructuur

- `pc_helper/`: configuratie, Windows-acties en lokale webserver.
- `web/`: het touchvriendelijke paneel voor de Android-browser.
- `tests/`: automatische tests voor configuratie, acties en HTTP-beveiliging.
- `config.example.json`: standaardknoppen en voorbeeld van de configuratie.
- `start-windows.bat`: eenvoudig startpunt voor Windows.
