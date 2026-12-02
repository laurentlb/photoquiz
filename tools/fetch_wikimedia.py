#!/usr/bin/env python3
"""Prépare un album d'exemple à partir de Wikimedia Commons.

Lit une liste de lieux (ex. examples/capitales-europe.json), trouve pour chacun
l'image principale Wikidata (P18) et ses coordonnées (P625), télécharge une
version 2560 px et écrit photos.json avec les crédits (auteur, licence, source),
prêt pour tools/import_photos.py.

    python tools/fetch_wikimedia.py examples/capitales-europe.json

Pour remplacer une image jugée peu parlante, ajouter "image": "Nom du fichier.jpg"
à l'entrée correspondante et relancer (les images déjà téléchargées sont gardées).
"""
import argparse
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

USER_AGENT = "Photoquiz/1.0 (example album builder; personal project)"
# Wikimedia ne sert sans restriction que des largeurs de vignettes standard (https://w.wiki/GHai).
WIDTH = 1920


def get_json(url, params):
    full = url + "?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": "2"})
    req = urllib.request.Request(full, headers={"User-Agent": USER_AGENT})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except Exception as e:  # réseau capricieux : on réessaie
            if attempt == 3:
                raise
            print(f"  nouvel essai ({e})", file=sys.stderr)
            time.sleep(2 ** attempt)


def chunks(seq, n):
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


def wikidata_ids(titles, wiki):
    """Titre Wikipédia -> identifiant Wikidata (en suivant les redirections)."""
    out = {}
    for batch in chunks(titles, 50):
        d = get_json(f"https://{wiki}.wikipedia.org/w/api.php", {
            "action": "query", "prop": "pageprops", "ppprop": "wikibase_item",
            "redirects": 1, "titles": "|".join(batch),
        })["query"]
        alias = {}
        for kind in ("normalized", "redirects"):
            for n in d.get(kind, []):
                alias[n["from"]] = n["to"]
        found = {p["title"]: p.get("pageprops", {}).get("wikibase_item") for p in d["pages"]}
        for t in batch:
            final = t
            while final in alias:
                final = alias[final]
            out[t] = found.get(final)
    return out


def wikidata_claims(qids):
    """Identifiant Wikidata -> (image P18, latitude, longitude)."""
    out = {}
    for batch in chunks(qids, 50):
        d = get_json("https://www.wikidata.org/w/api.php", {
            "action": "wbgetentities", "ids": "|".join(batch), "props": "claims",
        })
        for qid, ent in d["entities"].items():
            claims = ent.get("claims", {})

            def first(prop):
                for c in claims.get(prop, []):
                    v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
                    if v is not None:
                        return v
                return None

            coord = first("P625") or {}
            out[qid] = (first("P18"), coord.get("latitude"), coord.get("longitude"))
    return out


def strip_html(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s or "")).strip()


def commons_info(filenames):
    """Nom de fichier Commons -> URL de la vignette, page source, auteur, licence."""
    out = {}
    for batch in chunks(filenames, 40):
        d = get_json("https://commons.wikimedia.org/w/api.php", {
            "action": "query", "prop": "imageinfo", "iiprop": "url|extmetadata",
            "iiurlwidth": WIDTH, "titles": "|".join("File:" + f for f in batch),
        })["query"]
        alias = {n["to"]: n["from"] for n in d.get("normalized", [])}
        for page in d["pages"]:
            if "imageinfo" not in page:
                continue
            info = page["imageinfo"][0]
            meta = info.get("extmetadata", {})
            name = alias.get(page["title"], page["title"])[len("File:"):]
            out[name] = {
                "url": info.get("thumburl") or info["url"],
                "page": info["descriptionurl"],
                "artist": strip_html(meta.get("Artist", {}).get("value")) or "auteur inconnu",
                "license": strip_html(meta.get("LicenseShortName", {}).get("value")),
            }
    return out


def slug(s):
    s = re.sub(r"[^\w]+", "-", s.lower(), flags=re.UNICODE).strip("-")
    return s or "photo"


def download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 4:
                raise
            wait = min(120, int(e.headers.get("Retry-After") or 0) or 5 * 2 ** attempt)
            print(f"  trop de requêtes, pause de {wait} s", file=sys.stderr)
            time.sleep(wait)
    if not data.startswith(b"\xff\xd8"):
        raise ValueError("pas un JPEG")
    dest.write_bytes(data)


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("spec", type=Path, help="liste des lieux (JSON)")
    ap.add_argument("--out", type=Path, help="dossier de sortie (défaut : à côté de la liste, même nom)")
    args = ap.parse_args()

    spec = json.loads(args.spec.read_text(encoding="utf-8"))
    out_dir = args.out or args.spec.with_suffix("")
    img_dir = out_dir / "images"
    img_dir.mkdir(parents=True, exist_ok=True)
    items = spec["items"]
    wiki = spec.get("source_wiki", "fr")

    print("Wikidata…")
    qids = wikidata_ids([it["wiki"] for it in items], wiki)
    claims = wikidata_claims([q for q in qids.values() if q])

    for it in items:
        q = qids.get(it["wiki"])
        image, lat, lon = claims.get(q, (None, None, None)) if q else (None, None, None)
        it["_image"] = it.get("image") or image
        it["_lat"], it["_lon"] = lat, lon

    print("Commons…")
    infos = commons_info([it["_image"] for it in items if it["_image"]])

    # Fichier source de chaque image déjà téléchargée (d'après le photos.json précédent).
    previous = out_dir / "photos.json"
    sources = {}
    if previous.exists():
        for p in json.loads(previous.read_text(encoding="utf-8")).get("photos", []):
            sources[Path(p["file"]).name] = p.get("source_file")

    photos, missing = [], []
    for it in items:
        info = infos.get(it["_image"] or "")
        if not info:
            missing.append(it["city"])
            continue
        ext = ".png" if info["url"].lower().endswith(".png") else ".jpg"
        name = slug(it["city"]) + ext
        dest = img_dir / name
        # Changer d'image source (champ "image") force un nouveau téléchargement.
        if not dest.exists() or sources.get(name) != it["_image"]:
            print(f"  {it['city']} : {it['_image']}")
            try:
                download(info["url"], dest)
            except Exception as e:
                missing.append(f"{it['city']} ({e})")
                continue
            time.sleep(2)
        sources[name] = it["_image"]
        photos.append({
            "file": f"images/{name}",
            "city": it["city"],
            "country": it["country"],
            "lat": it["_lat"],
            "lon": it["_lon"],
            "credit": f"Photo : {info['artist']}" + (f", {info['license']}" if info["license"] else "")
                      + ", via Wikimedia Commons",
            "credit_url": info["page"],
            "source_file": it["_image"],
        })

    manifest = {"album": spec["album"], "description": spec.get("description"), "photos": photos}
    (out_dir / "photos.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(photos)} photos prêtes dans {out_dir}")
    if missing:
        print("Sans image : " + ", ".join(missing), file=sys.stderr)


if __name__ == "__main__":
    main()
