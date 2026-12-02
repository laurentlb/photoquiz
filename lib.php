<?php
// Fonctions partagées : configuration, base SQLite, sessions, droits d'accès.
declare(strict_types=1);

if (file_exists(__DIR__ . '/config.php')) {
    require __DIR__ . '/config.php';
}
// Dossier des données (base + photos). Peut être placé hors de la racine web via config.php.
if (!defined('DATA_DIR')) {
    define('DATA_DIR', __DIR__ . '/data');
}
define('PHOTO_DIR', DATA_DIR . '/photos');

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
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
        CREATE TABLE IF NOT EXISTS photos (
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
        CREATE INDEX IF NOT EXISTS photos_hash ON photos(orig_hash);
        CREATE TABLE IF NOT EXISTS albums (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT
        );
        CREATE TABLE IF NOT EXISTS album_photos (
            album_id INTEGER NOT NULL, photo_id INTEGER NOT NULL,
            PRIMARY KEY (album_id, photo_id)
        );
        CREATE TABLE IF NOT EXISTS players (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            token TEXT NOT NULL UNIQUE
        );
        CREATE TABLE IF NOT EXISTS player_albums (
            player_id INTEGER NOT NULL, album_id INTEGER NOT NULL,
            PRIMARY KEY (player_id, album_id)
        );
    ");
    return $pdo;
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

function is_admin(): bool
{
    start_session();
    return !empty($_SESSION['admin']);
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

function player_album_ids(int $playerId): array
{
    return array_map('intval', q('SELECT album_id FROM player_albums WHERE player_id = ?', [$playerId])
        ->fetchAll(PDO::FETCH_COLUMN));
}

function photo_path(string $file, bool $thumb): string
{
    return PHOTO_DIR . '/' . $file . ($thumb ? '_t' : '') . '.jpg';
}
