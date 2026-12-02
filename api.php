<?php
// API JSON : api.php?a=<action>
declare(strict_types=1);
require __DIR__ . '/lib.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function out($data): void
{
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function fail(string $msg, int $code = 400): void
{
    http_response_code($code);
    out(['error' => $msg]);
}

function require_post(): void
{
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        fail('POST requis', 405);
    }
    // Un en-tête personnalisé ne peut pas être envoyé par un formulaire d'un autre site.
    if (($_SERVER['HTTP_X_PHOTOQUIZ'] ?? '') !== '1') {
        fail('Requête refusée', 403);
    }
}

function require_admin(): void
{
    require_post();
    if (!is_admin()) {
        fail('Connexion requise', 401);
    }
}

function int_or_null($v): ?int
{
    if ($v === null || $v === '') {
        return null;
    }
    return (int)$v;
}

function float_or_null($v): ?float
{
    if ($v === null || $v === '') {
        return null;
    }
    return (float)$v;
}

function str_or_null($v): ?string
{
    if ($v === null) {
        return null;
    }
    $v = trim((string)$v);
    return $v === '' ? null : $v;
}

function clean_people($v): ?string
{
    if (is_array($v)) {
        $v = implode(',', $v);
    }
    $names = array_filter(array_map('trim', explode(',', (string)$v)), 'strlen');
    $names = array_values(array_unique($names));
    return $names ? implode(', ', $names) : null;
}

function photo_row(array $r): array
{
    return [
        'id' => (int)$r['id'],
        'w' => (int)$r['width'],
        'h' => (int)$r['height'],
        'year' => int_or_null($r['year']),
        'month' => int_or_null($r['month']),
        'day' => int_or_null($r['day']),
        'approx' => (bool)$r['approx'],
        'lat' => float_or_null($r['lat']),
        'lon' => float_or_null($r['lon']),
        'country' => $r['country'],
        'city' => $r['city'],
        'place' => $r['place'],
        'event' => $r['event'],
        'people' => $r['people'] ? array_map('trim', explode(',', $r['people'])) : [],
        'story' => $r['story'],
    ];
}

function ids_in(array $ids): array
{
    $ids = array_values(array_unique(array_map('intval', $ids)));
    if (!$ids) {
        fail('Aucune photo sélectionnée');
    }
    return [$ids, implode(',', array_fill(0, count($ids), '?'))];
}

$a = $_GET['a'] ?? '';
$in = [];
if (($_SERVER['CONTENT_TYPE'] ?? '') !== '' && str_starts_with($_SERVER['CONTENT_TYPE'], 'application/json')) {
    $in = json_decode(file_get_contents('php://input') ?: 'null', true) ?? [];
}

try {
    switch ($a) {

        // ---------- Administration : connexion ----------

        case 'status':
            out(['needsSetup' => get_setting('admin_hash') === null, 'admin' => is_admin()]);

        case 'setup':
            require_post();
            if (get_setting('admin_hash') !== null) {
                fail('Mot de passe déjà défini', 403);
            }
            $pw = (string)($in['password'] ?? '');
            if (strlen($pw) < 8) {
                fail('Mot de passe trop court (8 caractères minimum)');
            }
            set_setting('admin_hash', password_hash($pw, PASSWORD_DEFAULT));
            start_session(true);
            session_regenerate_id(true);
            $_SESSION['admin'] = true;
            out(['ok' => true]);

        case 'login':
            require_post();
            $hash = get_setting('admin_hash');
            if ($hash === null || !password_verify((string)($in['password'] ?? ''), $hash)) {
                sleep(2);
                fail('Mot de passe incorrect', 401);
            }
            start_session(true);
            session_regenerate_id(true);
            $_SESSION['admin'] = true;
            out(['ok' => true]);

        case 'logout':
            require_post();
            start_session(true);
            $_SESSION = [];
            session_destroy();
            out(['ok' => true]);

        // ---------- Joueurs ----------

        case 'play':
            $p = player_by_token($_GET['k'] ?? null);
            if (!$p) {
                fail('Lien invalide', 404);
            }
            $albums = q('SELECT a.id, a.name, a.description,
                    (SELECT COUNT(*) FROM album_photos ap WHERE ap.album_id = a.id) AS count
                FROM albums a JOIN player_albums pa ON pa.album_id = a.id
                WHERE pa.player_id = ? ORDER BY a.name', [$p['id']])->fetchAll();
            foreach ($albums as &$al) {
                $al['id'] = (int)$al['id'];
                $al['count'] = (int)$al['count'];
            }
            out(['name' => $p['name'], 'albums' => $albums]);

        case 'play_photos':
            $p = player_by_token($_GET['k'] ?? null);
            if (!$p) {
                fail('Lien invalide', 404);
            }
            $allowed = player_album_ids((int)$p['id']);
            $wanted = array_map('intval', explode(',', (string)($_GET['albums'] ?? '')));
            $albums = array_values(array_intersect($wanted, $allowed));
            if (!$albums) {
                out(['photos' => []]);
            }
            $ph = implode(',', array_fill(0, count($albums), '?'));
            $rows = q("SELECT * FROM photos WHERE id IN
                (SELECT photo_id FROM album_photos WHERE album_id IN ($ph))", $albums)->fetchAll();
            out(['photos' => array_map('photo_row', $rows)]);

        // ---------- Administration : photos ----------

        case 'photos':
            if (!is_admin()) {
                fail('Connexion requise', 401);
            }
            $rows = q('SELECT p.*, (SELECT GROUP_CONCAT(album_id) FROM album_photos ap WHERE ap.photo_id = p.id) AS albums
                FROM photos p ORDER BY p.id DESC')->fetchAll();
            $photos = array_map(function ($r) {
                $p = photo_row($r);
                $p['albums'] = $r['albums'] ? array_map('intval', explode(',', $r['albums'])) : [];
                $p['name'] = $r['orig_name'];
                return $p;
            }, $rows);
            out(['photos' => $photos]);

        case 'upload':
            require_admin();
            $meta = json_decode((string)($_POST['meta'] ?? '{}'), true) ?: [];
            $albumId = int_or_null($_POST['album'] ?? null);
            $hash = str_or_null($meta['hash'] ?? null);

            if ($hash !== null) {
                $existing = q('SELECT id FROM photos WHERE orig_hash = ?', [$hash])->fetchColumn();
                if ($existing !== false) {
                    if ($albumId) {
                        q('INSERT OR IGNORE INTO album_photos (album_id, photo_id) VALUES (?, ?)', [$albumId, $existing]);
                    }
                    out(['id' => (int)$existing, 'duplicate' => true]);
                }
            }

            foreach (['image', 'thumb'] as $f) {
                if (!isset($_FILES[$f]) || $_FILES[$f]['error'] !== UPLOAD_ERR_OK) {
                    fail("Fichier manquant ou trop gros ($f)");
                }
                $info = @getimagesize($_FILES[$f]['tmp_name']);
                if (!$info || $info[2] !== IMAGETYPE_JPEG) {
                    fail('Le fichier envoyé n\'est pas un JPEG');
                }
            }
            $info = getimagesize($_FILES['image']['tmp_name']);
            $file = bin2hex(random_bytes(10));
            if (!move_uploaded_file($_FILES['image']['tmp_name'], photo_path($file, false))
                || !move_uploaded_file($_FILES['thumb']['tmp_name'], photo_path($file, true))) {
                fail('Impossible d\'enregistrer le fichier', 500);
            }
            q('INSERT INTO photos (file, width, height, year, month, day, lat, lon, orig_name, orig_hash)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                $file, $info[0], $info[1],
                int_or_null($meta['year'] ?? null), int_or_null($meta['month'] ?? null), int_or_null($meta['day'] ?? null),
                float_or_null($meta['lat'] ?? null), float_or_null($meta['lon'] ?? null),
                str_or_null($meta['name'] ?? null), $hash,
            ]);
            $id = (int)db()->lastInsertId();
            if ($albumId) {
                q('INSERT OR IGNORE INTO album_photos (album_id, photo_id) VALUES (?, ?)', [$albumId, $id]);
            }
            out(['id' => $id]);

        case 'update':
            require_admin();
            [$ids, $ph] = ids_in($in['ids'] ?? []);
            $fields = $in['fields'] ?? [];
            $conv = [
                'year' => 'int_or_null', 'month' => 'int_or_null', 'day' => 'int_or_null',
                'lat' => 'float_or_null', 'lon' => 'float_or_null',
                'country' => 'str_or_null', 'city' => 'str_or_null', 'place' => 'str_or_null',
                'event' => 'str_or_null', 'story' => 'str_or_null',
                'people' => 'clean_people',
                'approx' => fn($v) => $v ? 1 : 0,
            ];
            $sets = [];
            $params = [];
            foreach ($fields as $k => $v) {
                if (isset($conv[$k])) {
                    $sets[] = "$k = ?";
                    $params[] = $conv[$k]($v);
                }
            }
            db()->beginTransaction();
            if ($sets) {
                q('UPDATE photos SET ' . implode(', ', $sets) . " WHERE id IN ($ph)", array_merge($params, $ids));
            }
            foreach (($in['addAlbums'] ?? []) as $al) {
                foreach ($ids as $id) {
                    q('INSERT OR IGNORE INTO album_photos (album_id, photo_id) VALUES (?, ?)', [(int)$al, $id]);
                }
            }
            foreach (($in['removeAlbums'] ?? []) as $al) {
                q("DELETE FROM album_photos WHERE album_id = ? AND photo_id IN ($ph)", array_merge([(int)$al], $ids));
            }
            db()->commit();
            out(['ok' => true]);

        case 'delete_photos':
            require_admin();
            [$ids, $ph] = ids_in($in['ids'] ?? []);
            $files = q("SELECT file FROM photos WHERE id IN ($ph)", $ids)->fetchAll(PDO::FETCH_COLUMN);
            db()->beginTransaction();
            q("DELETE FROM album_photos WHERE photo_id IN ($ph)", $ids);
            q("DELETE FROM photos WHERE id IN ($ph)", $ids);
            db()->commit();
            foreach ($files as $f) {
                @unlink(photo_path($f, false));
                @unlink(photo_path($f, true));
            }
            out(['ok' => true]);

        // ---------- Administration : albums ----------

        case 'albums':
            if (!is_admin()) {
                fail('Connexion requise', 401);
            }
            $rows = q('SELECT a.id, a.name, a.description,
                (SELECT COUNT(*) FROM album_photos ap WHERE ap.album_id = a.id) AS count
                FROM albums a ORDER BY a.name')->fetchAll();
            foreach ($rows as &$r) {
                $r['id'] = (int)$r['id'];
                $r['count'] = (int)$r['count'];
            }
            out(['albums' => $rows]);

        case 'album_save':
            require_admin();
            $name = str_or_null($in['name'] ?? null);
            if ($name === null) {
                fail('Nom manquant');
            }
            $desc = str_or_null($in['description'] ?? null);
            if (!empty($in['id'])) {
                q('UPDATE albums SET name = ?, description = ? WHERE id = ?', [$name, $desc, (int)$in['id']]);
                out(['id' => (int)$in['id']]);
            }
            q('INSERT INTO albums (name, description) VALUES (?, ?)', [$name, $desc]);
            out(['id' => (int)db()->lastInsertId()]);

        case 'album_delete':
            require_admin();
            $id = (int)($in['id'] ?? 0);
            db()->beginTransaction();
            q('DELETE FROM album_photos WHERE album_id = ?', [$id]);
            q('DELETE FROM player_albums WHERE album_id = ?', [$id]);
            q('DELETE FROM albums WHERE id = ?', [$id]);
            db()->commit();
            out(['ok' => true]);

        // ---------- Administration : joueurs ----------

        case 'players':
            if (!is_admin()) {
                fail('Connexion requise', 401);
            }
            $rows = q('SELECT p.id, p.name, p.token,
                (SELECT GROUP_CONCAT(album_id) FROM player_albums pa WHERE pa.player_id = p.id) AS albums
                FROM players p ORDER BY p.name')->fetchAll();
            foreach ($rows as &$r) {
                $r['id'] = (int)$r['id'];
                $r['albums'] = $r['albums'] ? array_map('intval', explode(',', $r['albums'])) : [];
            }
            out(['players' => $rows]);

        case 'player_save':
            require_admin();
            $name = str_or_null($in['name'] ?? null);
            $id = (int)($in['id'] ?? 0);
            db()->beginTransaction();
            if ($id) {
                if ($name !== null) {
                    q('UPDATE players SET name = ? WHERE id = ?', [$name, $id]);
                }
            } else {
                if ($name === null) {
                    fail('Nom manquant');
                }
                q('INSERT INTO players (name, token) VALUES (?, ?)', [$name, new_token()]);
                $id = (int)db()->lastInsertId();
            }
            if (isset($in['albums']) && is_array($in['albums'])) {
                q('DELETE FROM player_albums WHERE player_id = ?', [$id]);
                foreach ($in['albums'] as $al) {
                    q('INSERT OR IGNORE INTO player_albums (player_id, album_id) VALUES (?, ?)', [$id, (int)$al]);
                }
            }
            if (!empty($in['newToken'])) {
                q('UPDATE players SET token = ? WHERE id = ?', [new_token(), $id]);
            }
            db()->commit();
            out(['id' => $id]);

        case 'player_delete':
            require_admin();
            $id = (int)($in['id'] ?? 0);
            db()->beginTransaction();
            q('DELETE FROM player_albums WHERE player_id = ?', [$id]);
            q('DELETE FROM players WHERE id = ?', [$id]);
            db()->commit();
            out(['ok' => true]);

        default:
            fail('Action inconnue', 404);
    }
} catch (Throwable $e) {
    if (db()->inTransaction()) {
        db()->rollBack();
    }
    fail('Erreur serveur : ' . $e->getMessage(), 500);
}
