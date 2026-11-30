import os
from hashlib import sha256
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
APP_VERSION = "1.5.0"
FIRST_RELEASE = "1.0.0"
MIN_CATALOG_RELEASE = (1, 1, 0)
DATABASE = ROOT / Path(os.environ.get("GAME_DATABASE", "game.sqlite3")).expanduser()
GUEST_ONLY = os.environ.get("GAME_GUEST_ONLY") == "true"
DEV_MODE = os.environ.get("GAME_DEV_MODE") == "true"
PUBLIC_ACCOUNTS = not GUEST_ONLY and os.environ.get("GAME_PUBLIC_ACCOUNTS") == "true"
LEVEL_DATA = ROOT / "levels"
CASE_DATA = ROOT / "cases"
WEB = ROOT / "web"
STATIC = WEB / "static"
RESOURCES = WEB / "resources"


def positive_setting(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, default))
        if value > 0:
            return value
    except ValueError:
        pass
    raise ValueError(f"{name} debe ser un entero positivo.")


def static_prefix() -> str:
    revision = sha256()
    for directory in (STATIC, RESOURCES):
        for path in sorted(directory.rglob("*")):
            if path.is_file():
                revision.update(path.relative_to(WEB).as_posix().encode())
                revision.update(path.read_bytes())
    return f"/static/{revision.hexdigest()[:12]}"


STATIC_PREFIX = static_prefix()
