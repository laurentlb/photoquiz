<?php
// Fonctions partagées : configuration, base SQLite, sessions, droits d'accès.
declare(strict_types=1);

if (file_exists(__DIR__ . '/config.php')) {
    require __DIR__ . '/config.php';
}
// Dossier des données (base + photos). Peut être placé hors de la racine web
// via config.php, ou via la variable d'environnement PHOTOQUIZ_DATA_DIR (tests).
if (!defined('DATA_DIR')) {
    define('DATA_DIR', getenv('PHOTOQUIZ_DATA_DIR') ?: __DIR__ . '/data');
}
define('PHOTO_DIR', DATA_DIR . '/photos');

// Chaque entrée fait passer la base à la version suivante (PRAGMA user_version).
// Ne jamais modifier une migration existante : en ajouter une nouvelle.
const MIGRATIONS = [
    // 1 : schéma initial
    "CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT);
     CREATE TABLE photos (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         file TEXT NOT NULL,
         width INTEGER, height INTEGER,
         year INTEGER, month INTEGER, day INTEGER,
         approx INTEGER NOT NULL DEFAULT 0,
         lat REAL, lon REAL,
         country TEXT, city TEXT, place TEXT,
         event TEXT, people TEXT, story TEXT,
         orig_name TEXT, orig_hash TEXT,
         created_at TEXT DEFAULT CURRENT_TIMESTAMP
     );
     CREATE INDEX photos_hash ON photos(orig_hash);
     CREATE TABLE albums (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT);
     CREATE TABLE album_photos (album_id INTEGER NOT NULL, photo_id INTEGER NOT NULL, PRIMARY KEY (album_id, photo_id));
     CREATE TABLE players (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE);
     CREATE TABLE player_albums (player_id INTEGER NOT NULL, album_id INTEGER NOT NULL, PRIMARY KEY (player_id, album_id));",
    // 2 : albums publics, crédits des photos (auteur, licence, source)
    "ALTER TABLE albums ADD COLUMN public INTEGER NOT NULL DEFAULT 0;
     ALTER TABLE photos ADD COLUMN credit TEXT;
     ALTER TABLE photos ADD COLUMN credit_url TEXT;",
];

function db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    if (!is_dir(PHOTO_DIR)) {
        mkdir(PHOTO_DIR, 0755, true);
    }
    // Interdit l'accès direct aux fichiers de données.
    $ht = DATA_DIR . '/.htaccess';
    if (!file_exists($ht)) {
        file_put_contents($ht, "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n"
            . "<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n");
    }
    $pdo = new PDO('sqlite:' . DATA_DIR . '/photoquiz.sqlite');
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $pdo->exec('PRAGMA busy_timeout = 5000');
    migrate($pdo);
    return $pdo;
}

function migrate(PDO $pdo): void
{
    $version = (int)$pdo->query('PRAGMA user_version')->fetchColumn();
    // Bases créées avant le système de migrations : le schéma initial existe déjà.
    if ($version === 0 && $pdo->query("SELECT 1 FROM sqlite_master WHERE name = 'photos'")->fetchColumn()) {
        $version = 1;
    }
    for ($v = $version; $v < count(MIGRATIONS); $v++) {
        $pdo->beginTransaction();
        $pdo->exec(MIGRATIONS[$v]);
        $pdo->exec('PRAGMA user_version = ' . ($v + 1));
        $pdo->commit();
    }
}

function q(string $sql, array $params = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute($params);
    return $st;
}

function get_setting(string $k): ?string
{
    $v = q('SELECT v FROM settings WHERE k = ?', [$k])->fetchColumn();
    return $v === false ? null : $v;
}

function set_setting(string $k, string $v): void
{
    q('INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)', [$k, $v]);
}

function start_session(bool $write = false): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    session_name('photoquiz');
    session_set_cookie_params([
        'lifetime' => 60 * 60 * 24 * 60,
        'path' => '/',
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    ini_set('session.gc_maxlifetime', (string)(60 * 60 * 24 * 60));
    // En lecture seule, on libère tout de suite le verrou de session
    // (sinon les miniatures se chargeraient une par une).
    session_start($write ? [] : ['read_and_close' => true]);
}

/** Marque de session liée au mot de passe actuel : changer le mot de passe déconnecte tout le monde. */
function admin_marker(): ?string
{
    $hash = get_setting('admin_hash');
    return $hash === null ? null : hash('sha256', $hash);
}

function is_admin(): bool
{
    start_session();
    $marker = admin_marker();
    return $marker !== null && is_string($_SESSION['admin'] ?? null) && hash_equals($marker, $_SESSION['admin']);
}

function new_token(): string
{
    return rtrim(strtr(base64_encode(random_bytes(12)), '+/', '-_'), '=');
}

function player_by_token(?string $token): ?array
{
    if (!$token) {
        return null;
    }
    $p = q('SELECT id, name FROM players WHERE token = ?', [$token])->fetch();
    return $p ?: null;
}

/** Albums visibles : les albums publics, plus ceux attribués au joueur. */
function visible_album_ids(?array $player): array
{
    $sql = 'SELECT id FROM albums WHERE public = 1';
    $params = [];
    if ($player) {
        $sql .= ' UNION SELECT album_id FROM player_albums WHERE player_id = ?';
        $params[] = $player['id'];
    }
    return array_map('intval', q($sql, $params)->fetchAll(PDO::FETCH_COLUMN));
}

function can_see_photo(int $photoId, ?array $player): bool
{
    $albums = visible_album_ids($player);
    if (!$albums) {
        return false;
    }
    $ph = implode(',', array_fill(0, count($albums), '?'));
    return (bool)q("SELECT 1 FROM album_photos WHERE photo_id = ? AND album_id IN ($ph)",
        array_merge([$photoId], $albums))->fetchColumn();
}

function photo_path(string $file, bool $thumb): string
{
    return PHOTO_DIR . '/' . $file . ($thumb ? '_t' : '') . '.jpg';
}
