#!/usr/bin/env python3
"""Importe un lot de photos décrites dans un fichier JSON vers un site Photoquiz.

    python tools/import_photos.py https://exemple.fr/photoquiz examples/capitales-europe/photos.json --public

Le fichier JSON contient {"album": "...", "description": "...", "photos": [{"file": "images/x.jpg",
"city": "...", "country": "...", "year": 1985, "lat": ..., "lon": ..., "credit": "...", ...}]}.
Les chemins sont relatifs au fichier JSON. Chaque photo est réduite comme dans l'interface
(2560 px + miniature 480 px). Les doublons sont ignorés par le serveur.

Le mot de passe administrateur est demandé, ou lu dans la variable PHOTOQUIZ_PASSWORD.
Nécessite Pillow (pip install pillow).
"""
import argparse
import getpass
import hashlib
import http.cookiejar
import io
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from PIL import Image, ImageOps

FIELDS = ("year", "month", "day", "approx", "lat", "lon", "country", "city", "place",
          "event", "people", "story", "credit", "credit_url")
BIG, THUMB = 2560, 480


class Site:
    def __init__(self, base):
        self.base = base.rstrip("/") + "/"
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, action, body=None, files=None):
        url = self.base + "api.php?" + urllib.parse.urlencode({"a": action})
        headers = {"X-Photoquiz": "1", "User-Agent": "photoquiz-import/1.0"}
        data = None
        if files is not None:
            boundary = uuid.uuid4().hex
            data = multipart(boundary, body or {}, files)
            headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
        elif body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, headers=headers)
        try:
            with self.opener.open(req, timeout=120) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            try:
                msg = json.load(e).get("error")
            except Exception:
                msg = None
            raise SystemExit(f"Erreur {e.code} sur {action} : {msg or e.reason}")


def multipart(boundary, fields, files):
    out = io.BytesIO()
    for k, v in fields.items():
        out.write(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    for k, (name, content) in files.items():
        out.write(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"; filename="{name}"\r\n'
                  f'Content-Type: image/jpeg\r\n\r\n'.encode())
        out.write(content)
        out.write(b"\r\n")
    out.write(f"--{boundary}--\r\n".encode())
    return out.getvalue()


def jpeg(img, size, quality):
    im = img.copy()
    im.thumbnail((size, size), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=quality, optimize=True, progressive=True)
    return buf.getvalue()


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("site", help="adresse du site, ex. https://exemple.fr/photoquiz")
    ap.add_argument("manifest", type=Path, help="fichier JSON décrivant les photos")
    ap.add_argument("--album", help="nom de l'album (défaut : celui du fichier JSON)")
    ap.add_argument("--public", action="store_true", help="rendre l'album public")
    args = ap.parse_args()

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    album_name = args.album or manifest.get("album")
    if not album_name:
        raise SystemExit("Nom d'album manquant (--album)")

    site = Site(args.site)
    password = os.environ.get("PHOTOQUIZ_PASSWORD") or getpass.getpass("Mot de passe administrateur : ")
    site.call("login", {"password": password})

    albums = site.call("albums")["albums"]
    album = next((a for a in albums if a["name"] == album_name), None)
    album_id = album["id"] if album else site.call("album_save", {"name": album_name})["id"]
    settings = {"id": album_id}
    if manifest.get("description"):
        settings["description"] = manifest["description"]
    if args.public:
        settings["public"] = True
    site.call("album_save", settings)

    root = args.manifest.parent
    added = dup = 0
    photos = manifest["photos"]
    for i, p in enumerate(photos, 1):
        path = root / p["file"]
        raw = path.read_bytes()
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
        meta = {k: p[k] for k in FIELDS if p.get(k) is not None}
        meta.update(name=path.name, hash=hashlib.sha256(raw).hexdigest())
        r = site.call("upload", {"meta": json.dumps(meta), "album": album_id},
                      {"image": ("image.jpg", jpeg(img, BIG, 85)), "thumb": ("thumb.jpg", jpeg(img, THUMB, 75))})
        if r.get("duplicate"):
            dup += 1
        else:
            added += 1
        print(f"[{i}/{len(photos)}] {p.get('city') or path.name}{' (déjà présente)' if r.get('duplicate') else ''}")

    print(f"Album « {album_name} » : {added} ajoutée(s), {dup} déjà présente(s).")


if __name__ == "__main__":
    main()
