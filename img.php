<?php
// Sert une photo après vérification des droits : img.php?id=12[&t=1][&k=TOKEN]
declare(strict_types=1);
require __DIR__ . '/lib.php';

$id = (int)($_GET['id'] ?? 0);
$thumb = !empty($_GET['t']);

$row = q('SELECT file FROM photos WHERE id = ?', [$id])->fetch();
$ok = false;
if ($row) {
    if (is_admin()) {
        $ok = true;
    } elseif ($p = player_by_token($_GET['k'] ?? null)) {
        $ok = (bool)q('SELECT 1 FROM album_photos ap JOIN player_albums pa ON pa.album_id = ap.album_id
            WHERE ap.photo_id = ? AND pa.player_id = ?', [$id, $p['id']])->fetchColumn();
    }
}
$path = $ok ? photo_path($row['file'], $thumb) : '';
if (!$ok || !is_file($path)) {
    http_response_code(404);
    exit;
}

// Le nom de fichier est unique par upload : le contenu ne change jamais.
header('Content-Type: image/jpeg');
header('Content-Length: ' . filesize($path));
header('Cache-Control: private, max-age=31536000, immutable');
readfile($path);
