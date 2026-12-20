import argparse
import logging
import os
import socket
from pathlib import Path

from .config import ConfigError, ensure_config
from .server import StreamdeckServer

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def default_config_path():
    if os.name == "nt":
        base = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        return base / "ModWorx" / "Streamdeck" / "config.json"
    return Path.home() / ".config" / "modworx-streamdeck" / "config.json"


def local_addresses():
    addresses = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addresses.add(info[4][0])
    except socket.gaierror:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as connection:
            connection.connect(("192.168.1.1", 80))
            addresses.add(connection.getsockname()[0])
    except OSError:
        pass
    return sorted(address for address in addresses if not address.startswith("127."))


def parse_arguments():
    parser = argparse.ArgumentParser(description="Lokale Streamdeck-helper voor Windows 11.")
    connection = parser.add_mutually_exclusive_group()
    connection.add_argument("--lan", action="store_true", help="Beschikbaar maken op het lokale netwerk.")
    connection.add_argument("--host", help="Luisteradres; standaard 127.0.0.1.")
    parser.add_argument("--port", type=int, default=8765, help="Poort; standaard 8765.")
    parser.add_argument("--config", type=Path, default=default_config_path(), help="Pad naar config.json.")
    parser.add_argument("--web-root", type=Path, default=PROJECT_ROOT / "web", help="Pad naar de webbestanden.")
    parser.add_argument("--check", action="store_true", help="Alleen de configuratie controleren.")
    return parser.parse_args()


def main():
    args = parse_arguments()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    try:
        config = ensure_config(args.config, PROJECT_ROOT / "config.example.json")
        if args.check:
            print(f"Configuratie is geldig: {args.config}")
            return
        host = args.host or ("0.0.0.0" if args.lan else "127.0.0.1")
        if not 1 <= args.port <= 65535:
            raise ConfigError("De poort moet tussen 1 en 65535 liggen.")
        server = StreamdeckServer((host, args.port), config, args.web_root, config_path=args.config)
    except (ConfigError, OSError) as error:
        raise SystemExit(f"Fout: {error}") from error
    port = server.server_address[1]
    print(f"Koppelcode: {server.pairing_code}")
    print("Deze code verandert bij elke herstart. Deel hem alleen met je eigen apparaat.")
    if host == "0.0.0.0":
        print("Gebruik dit alleen op een vertrouwd prive-netwerk en stel geen port forwarding in.")
        addresses = local_addresses()
        for address in addresses:
            print(f"Android: http://{address}:{port}")
        if not addresses:
            print("Geen netwerkadres gevonden. Controleer de wifi-verbinding van de pc.")
    else:
        print(f"Lokaal: http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nDe helper stopt.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
