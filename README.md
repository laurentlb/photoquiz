# Photoquiz

Un quiz à partir de ses propres photos : retrouver le lieu, l'année, l'événement, les personnes, remettre des photos dans l'ordre… Pour se remémorer ses voyages, ou faire parler la famille autour de vieilles photos.

## Fonctionnement

- **Albums** : des ensembles de photos (« Voyages des parents », « Famille », « Amis »…). Une photo peut être dans plusieurs albums.
- **Joueurs** : chacun reçoit un lien secret (`https://…/?k=…`) et ne voit que les albums qu'on lui attribue. Pas de mot de passe à retenir.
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

Un jeu n'est proposé que si les photos sont assez renseignées. Les photos ratées ou jamais vues reviennent plus souvent (statistiques gardées dans le navigateur).

### Upload

Tout se fait dans le navigateur avant l'envoi :
- lecture de l'EXIF (date, GPS) ;
- redimensionnement en JPEG 2560 px + miniature 480 px (l'original n'est pas envoyé) ;
- détection des doublons (empreinte SHA-256 de l'original) ;
- pays et ville déduits du GPS via OpenStreetMap Nominatim (1 requête/s).

## Installation (hébergement mutualisé)

Prérequis : PHP ≥ 8.0 avec PDO SQLite (presque toujours activé), Apache, HTTPS.

1. Copier tous les fichiers dans un dossier du site (par ex. `/photoquiz/`), sauf `data/`.
2. Ouvrir `https://…/photoquiz/admin.html` **tout de suite** : la première visite demande de choisir le mot de passe administrateur.
3. Créer des albums, des joueurs, uploader des photos.

Les données (base SQLite + photos) sont dans `data/`, créé automatiquement et interdit d'accès direct (`.htaccess`). Les images passent par `img.php`, qui vérifie le lien du joueur. Pour placer les données hors de la racine web, copier `config.sample.php` en `config.php`.

Sauvegarde : il suffit de copier le dossier `data/`.

Si les gros envois échouent, vérifier `upload_max_filesize` / `post_max_size` (une photo réduite fait ~0,5–1 Mo).

## Fichiers

- `index.html`, `play.js` — le jeu
- `admin.html`, `admin.js` — l'administration
- `api.php` — API JSON ; `img.php` — service des images ; `lib.php` — base et sessions
- `common.js`, `style.css` — partagés
