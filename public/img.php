<?php
// Sert une photo après vérification des droits : img.php?id=12[&t=1][&k=TOKEN]
// Accès : administrateur, photo d'un album public, ou d'un album attribué au joueur.
declare(strict_types=1);
require __DIR__ . '/lib.php';

$id = (int)($_GET['id'] ?? 0);
$thumb = !empty($_GET['t']);

$row = q('SELECT file FROM photos WHERE id = ?', [$id])->fetch();
$ok = $row && (is_admin() || can_see_photo($id, player_by_token($_GET['k'] ?? null)));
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
