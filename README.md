# Photoquiz — carnet de souvenirs

Un jeu de mémoire à partir de ses propres photos : où était-ce, en quelle année, avec qui ? Pour se remémorer ses voyages, ou faire parler la famille autour de vieilles photos.

## Fonctionnement

- **Albums** : des ensembles de photos (« Voyages des parents », « Famille », « Amis »…). Une photo peut être dans plusieurs albums.
- **Albums publics** : visibles par tous, sans lien. Ils servent de vitrine (voir l'album d'exemple des capitales d'Europe).
- **Joueurs** : chacun reçoit un lien secret (`https://…/?k=…`) et voit les albums qu'on lui attribue, plus les albums publics. Pas de mot de passe à retenir.
- **Administration** (`admin.html`, protégée par mot de passe) : upload par glisser-déposer, éditeur des informations de chaque photo (édition par lot possible), gestion des albums et des joueurs.

### Jeux

| Jeu | Principe |
|---|---|
| Souvenirs | La photo, puis on révèle. Pas de score : pour en parler. |
| Où est-ce ? | Ville ou pays, 4 choix. |
| Quelle année ? | Curseur ; points selon l'écart (tolérance ±2 ans pour les dates « environ »). |
| Chronologie | Remettre 4 photos dans l'ordre. |
| Quel événement ? | 4 choix. |
| Qui est-ce ? | 4 choix. |
| Partie mixte | 10 questions de tous types. |

Un jeu n'est proposé que si les photos sont assez renseignées. Les photos ratées ou jamais vues reviennent plus souvent, et le meilleur score de chaque jeu est retenu (dans le navigateur). Clavier : 1–4 pour répondre, Entrée pour continuer.

### Upload

Tout se fait dans le navigateur avant l'envoi :
- lecture de l'EXIF (date, GPS) ;
- redimensionnement en JPEG 2560 px + miniature 480 px (l'original n'est pas envoyé) ;
- détection des doublons (empreinte SHA-256 de l'original) ;
- pays et ville déduits du GPS via OpenStreetMap Nominatim (1 requête/s).

Pour un gros lot déjà décrit (ou l'album d'exemple), il existe aussi un import en ligne de commande (voir plus bas).

## Installation (hébergement mutualisé)

Prérequis : PHP ≥ 8.0 avec PDO SQLite (presque toujours activé), Apache, HTTPS.

1. Copier le **contenu du dossier `public/`** dans un dossier du site (par ex. `/photoquiz/`).
2. Ouvrir `https://…/photoquiz/admin.html` **tout de suite** : la première visite demande de choisir le mot de passe administrateur.
3. Créer des albums, des joueurs, uploader des photos.

Les données (base SQLite + photos) sont dans `data/`, créé automatiquement et interdit d'accès direct (`.htaccess`) : vérifier que `https://…/photoquiz/data/photoquiz.sqlite` renvoie bien une erreur 403. Les images passent par `img.php`, qui vérifie les droits. Pour placer les données hors de la racine web, copier `config.sample.php` en `config.php`.

Sauvegarde : il suffit de copier le dossier `data/`. Le schéma de la base est mis à jour automatiquement (migrations) lors d'une nouvelle version.

Si les gros envois échouent, vérifier `upload_max_filesize` / `post_max_size` (une photo réduite fait ~0,5–1 Mo).

## Déploiement automatique (GitHub Actions)

À chaque push sur `main`, GitHub lance les tests puis, s'ils passent, envoie le contenu de `public/` sur le serveur, en SFTP par défaut, avec `lftp` (`.github/workflows/ci.yml`). Rien n'est jamais supprimé sur le serveur, et `data/` et `config.php` ne sont jamais touchés.

Configuration, une seule fois, dans le dépôt GitHub : *Settings → Environments → New environment* « FTP deployment », puis dans cet environnement :

| Nom | Type | Exemple |
|---|---|---|
| `FTP_PASSWORD` | **secret** (obligatoire) | mot de passe SFTP/FTP |
| `FTP_SERVER` | variable ou secret | `ftp.mon-hebergeur.fr` |
| `FTP_USERNAME` | variable ou secret | identifiant |
| `FTP_DIR` | variable ou secret | dossier du site sur le serveur, ex. `www/photoquiz/` |
| `FTP_PROTOCOL` | variable (facultative) | `sftp` par défaut ; sinon `ftps` (FTP chiffré) ou `ftp` |
| `FTP_PORT` | variable (facultative) | si le serveur n'utilise pas le port habituel (22 en SFTP) |

Un secret n'est plus jamais lisible une fois enregistré (même par vous) et est masqué dans les journaux ; une variable reste visible dans les réglages, ce qui est pratique pour les valeurs non sensibles. Ni l'un ni l'autre n'est visible du public, même si le dépôt est public. Si la configuration est incomplète, le déploiement est ignoré avec un avertissement qui dit ce qui manque. Un déploiement peut aussi être relancé à la main (*Actions → Tests et déploiement → Run workflow*).

En SFTP, la clé du serveur est acceptée sans vérification à chaque envoi. Un fichier supprimé du dépôt reste sur le serveur : l'effacer à la main si besoin.

## Album d'exemple : capitales d'Europe

46 capitales, photos Wikimedia Commons (auteur et licence affichés dans le jeu).

```sh
pip install pillow
python tools/fetch_wikimedia.py examples/capitales-europe.json     # télécharge les images et les crédits
python tools/import_photos.py https://exemple.fr/photoquiz examples/capitales-europe/photos.json --public
```

Pour changer une image, ajouter `"image": "Nom du fichier sur Commons.jpg"` à l'entrée dans `examples/capitales-europe.json` et relancer `fetch_wikimedia.py`. `import_photos.py` sert aussi pour n'importe quel lot de photos décrit dans un fichier JSON (voir l'aide `--help`).

## Développement

Pas d'étape de compilation : HTML, CSS et modules JavaScript servis tels quels.

```sh
npm test          # tests (logique du jeu + API PHP sur une base jetable)
npm run serve     # serveur local http://127.0.0.1:8123, données dans .local-data/
```

Il faut Node ≥ 20 et PHP ≥ 8.0 (variable `PHP` si `php` n'est pas dans le PATH). Les tests tournent aussi sur GitHub Actions, avant chaque déploiement.

### Organisation

- `public/` — ce qui est déployé
  - `index.html`, `assets/play.js` — le jeu ; `assets/game.js` — sa logique (pure, testée)
  - `admin.html`, `assets/admin.js` — l'administration
  - `api.php` — API JSON ; `img.php` — service des images ; `lib.php` — base, migrations, sessions
  - `assets/common.js`, `assets/icons.js`, `assets/style.css`, `assets/admin.css`
- `tests/` — tests (`node --test`), serveur de développement
- `tools/` — récupération Wikimedia et import en ligne de commande
- `examples/` — albums d'exemple
