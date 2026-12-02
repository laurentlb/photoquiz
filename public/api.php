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
    try {
        if (db()->inTransaction()) {
            db()->rollBack();
        }
    } catch (Throwable $e) {
        // base inaccessible : rien à annuler
    }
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

function require_admin(bool $post = true): void
{
    if ($post) {
        require_post();
    }
    if (!is_admin()) {
        fail('Connexion requise', 401);
    }
}

function int_or_null($v): ?int
{
    return ($v === null || $v === '') ? null : (int)$v;
}

function float_or_null($v): ?float
{
    return ($v === null || $v === '') ? null : (float)$v;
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

/** Champs modifiables d'une photo et leur conversion. */
function photo_fields(): array
{
    return [
        'year' => 'int_or_null', 'month' => 'int_or_null', 'day' => 'int_or_null',
        'approx' => fn($v) => $v ? 1 : 0,
        'lat' => 'float_or_null', 'lon' => 'float_or_null',
        'country' => 'str_or_null', 'city' => 'str_or_null', 'place' => 'str_or_null',
        'event' => 'str_or_null', 'people' => 'clean_people', 'story' => 'str_or_null',
        'credit' => 'str_or_null', 'credit_url' => 'str_or_null',
    ];
}

/** Ne garde que les champs connus, convertis. */
function clean_fields(array $fields): array
{
    $conv = photo_fields();
    $out = [];
    foreach ($fields as $k => $v) {
        if (isset($conv[$k])) {
            $out[$k] = $conv[$k]($v);
        }
    }
    if (isset($out['credit_url']) && !preg_match('#^https?://#i', $out['credit_url'])) {
        $out['credit_url'] = null;
    }
    return $out;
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
        'credit' => $r['credit'],
        'creditUrl' => $r['credit_url'],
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

/** Albums avec nombre de photos et quelques photos de couverture. */
function albums_info(?array $onlyIds = null): array
{
    $sql = 'SELECT a.id, a.name, a.description, a.public,
        (SELECT COUNT(*) FROM album_photos ap WHERE ap.album_id = a.id) AS count FROM albums a';
    $params = [];
    if ($onlyIds !== null) {
        if (!$onlyIds) {
            return [];
        }
        $sql .= ' WHERE a.id IN (' . implode(',', array_fill(0, count($onlyIds), '?')) . ')';
        $params = $onlyIds;
    }
    $rows = q($sql . ' ORDER BY a.public, a.name', $params)->fetchAll();
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['count'] = (int)$r['count'];
        $r['public'] = (bool)$r['public'];
        $r['covers'] = array_map('intval', q('SELECT photo_id FROM album_photos WHERE album_id = ?
            ORDER BY photo_id LIMIT 3', [$r['id']])->fetchAll(PDO::FETCH_COLUMN));
    }
    return $rows;
}

function add_to_album(int $albumId, array $photoIds): void
{
    foreach ($photoIds as $id) {
        q('INSERT OR IGNORE INTO album_photos (album_id, photo_id) VALUES (?, ?)', [$albumId, $id]);
    }
}

$a = $_GET['a'] ?? '';
$in = [];
if (str_starts_with($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) {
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
            $_SESSION['admin'] = admin_marker();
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
            $_SESSION['admin'] = admin_marker();
            out(['ok' => true]);

        case 'logout':
            require_post();
            start_session(true);
            $_SESSION = [];
            session_destroy();
            out(['ok' => true]);

        // ---------- Jeu (joueur avec lien secret, ou visiteur : albums publics) ----------

        case 'play':
            $token = $_GET['k'] ?? '';
            $p = player_by_token($token);
            if ($token !== '' && !$p) {
                fail('Lien invalide', 404);
            }
            out(['name' => $p['name'] ?? null, 'albums' => albums_info(visible_album_ids($p))]);

        case 'play_photos':
            $token = $_GET['k'] ?? '';
            $p = player_by_token($token);
            if ($token !== '' && !$p) {
                fail('Lien invalide', 404);
            }
            $wanted = array_map('intval', explode(',', (string)($_GET['albums'] ?? '')));
            $albums = array_values(array_intersect($wanted, visible_album_ids($p)));
            if (!$albums) {
                out(['photos' => []]);
            }
            $ph = implode(',', array_fill(0, count($albums), '?'));
            $rows = q("SELECT * FROM photos WHERE id IN
                (SELECT photo_id FROM album_photos WHERE album_id IN ($ph))", $albums)->fetchAll();
            out(['photos' => array_map('photo_row', $rows)]);

        // ---------- Administration : photos ----------

        case 'photos':
            require_admin(false);
            $rows = q('SELECT p.*, (SELECT GROUP_CONCAT(album_id) FROM album_photos ap WHERE ap.photo_id = p.id) AS albums
                FROM photos p ORDER BY p.id DESC')->fetchAll();
            out(['photos' => array_map(function ($r) {
                $p = photo_row($r);
                $p['albums'] = $r['albums'] ? array_map('intval', explode(',', $r['albums'])) : [];
                $p['name'] = $r['orig_name'];
                return $p;
            }, $rows)]);

        case 'upload':
            require_admin();
            $meta = json_decode((string)($_POST['meta'] ?? '{}'), true) ?: [];
            $albumId = int_or_null($_POST['album'] ?? null);
            $hash = str_or_null($meta['hash'] ?? null);

            if ($hash !== null) {
                $existing = q('SELECT id FROM photos WHERE orig_hash = ?', [$hash])->fetchColumn();
                if ($existing !== false) {
                    if ($albumId) {
                        add_to_album($albumId, [(int)$existing]);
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
            $fields = clean_fields($meta) + [
                'file' => $file, 'width' => $info[0], 'height' => $info[1],
                'orig_name' => str_or_null($meta['name'] ?? null), 'orig_hash' => $hash,
            ];
            q('INSERT INTO photos (' . implode(', ', array_keys($fields)) . ') VALUES ('
                . implode(', ', array_fill(0, count($fields), '?')) . ')', array_values($fields));
            $id = (int)db()->lastInsertId();
            if ($albumId) {
                add_to_album($albumId, [$id]);
            }
            out(['id' => $id]);

        case 'update':
            require_admin();
            [$ids, $ph] = ids_in($in['ids'] ?? []);
            $fields = clean_fields($in['fields'] ?? []);
            db()->beginTransaction();
            if ($fields) {
                $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($fields)));
                q("UPDATE photos SET $sets WHERE id IN ($ph)", array_merge(array_values($fields), $ids));
            }
            foreach (($in['addAlbums'] ?? []) as $al) {
                add_to_album((int)$al, $ids);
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
            require_admin(false);
            out(['albums' => albums_info()]);

        case 'album_save':
            require_admin();
            $id = (int)($in['id'] ?? 0);
            $name = str_or_null($in['name'] ?? null);
            if (!$id && $name === null) {
                fail('Nom manquant');
            }
            if (!$id) {
                q('INSERT INTO albums (name) VALUES (?)', [$name]);
                $id = (int)db()->lastInsertId();
            }
            if ($name !== null) {
                q('UPDATE albums SET name = ? WHERE id = ?', [$name, $id]);
            }
            if (array_key_exists('description', $in)) {
                q('UPDATE albums SET description = ? WHERE id = ?', [str_or_null($in['description']), $id]);
            }
            if (array_key_exists('public', $in)) {
                q('UPDATE albums SET public = ? WHERE id = ?', [$in['public'] ? 1 : 0, $id]);
            }
            out(['id' => $id]);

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
            require_admin(false);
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
            if (!$id && $name === null) {
                fail('Nom manquant');
            }
            db()->beginTransaction();
            if (!$id) {
                q('INSERT INTO players (name, token) VALUES (?, ?)', [$name, new_token()]);
                $id = (int)db()->lastInsertId();
            } elseif ($name !== null) {
                q('UPDATE players SET name = ? WHERE id = ?', [$name, $id]);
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
    error_log('photoquiz: ' . $e);
    fail('Erreur serveur', 500);
}
