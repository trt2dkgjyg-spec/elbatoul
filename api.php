<?php
/**
 * El-Batoul Hostinger Production Backend (PHP 8+ & PDO SQLite)
 * Zero-configuration deployment for Hostinger Business Web Hosting (public_html).
 * Mirrors server.js 1:1: Paginated 500+ projects, 2MB chunked video/photo uploads, Leads Inbox.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');

$rootDir    = __DIR__;
$storageDir = $rootDir . '/storage';
$uploadsDir = $rootDir . '/assets/uploads';
$chunksDir  = $storageDir . '/chunks';
$dbFile     = $storageDir . '/elbatoul.sqlite';

foreach ([$storageDir, $uploadsDir, $chunksDir] as $dir) {
    if (!is_dir($dir)) {
        mkdir($dir, 0755, true);
    }
}

$pdo = new PDO('sqlite:' . $dbFile);
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
$pdo->exec("PRAGMA journal_mode = WAL;");

$pdo->exec("
  CREATE TABLE IF NOT EXISTS kv_store (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title_ar TEXT NOT NULL,
    title_en TEXT DEFAULT '',
    location_ar TEXT DEFAULT '',
    location_en TEXT DEFAULT '',
    category TEXT DEFAULT 'residential',
    sector_ar TEXT DEFAULT '',
    sector_en TEXT DEFAULT '',
    divisions_ar TEXT DEFAULT '',
    divisions_en TEXT DEFAULT '',
    desc_ar TEXT DEFAULT '',
    desc_en TEXT DEFAULT '',
    images_json TEXT DEFAULT '[]',
    video TEXT DEFAULT '',
    video_duration REAL DEFAULT 0,
    completed INTEGER DEFAULT 1,
    pinned INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_proj_cat ON projects(category);
  CREATE INDEX IF NOT EXISTS idx_proj_pin ON projects(pinned DESC, created_at DESC);
  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    division TEXT DEFAULT '',
    location TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    status TEXT DEFAULT 'new',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );
");

function getKv(PDO $pdo, string $k): mixed {
    $st = $pdo->prepare("SELECT v FROM kv_store WHERE k = ?");
    $st->execute([$k]);
    $row = $st->fetch();
    return $row ? json_decode($row['v'], true) : null;
}

function setKv(PDO $pdo, string $k, mixed $val): void {
    $st = $pdo->prepare("INSERT INTO kv_store (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v");
    $st->execute([$k, json_encode($val, JSON_UNESCAPED_UNICODE)]);
}

if (!getKv($pdo, 'php_auth')) {
    setKv($pdo, 'php_auth', ['hash' => password_hash('elbatoul2026', PASSWORD_DEFAULT)]);
}

// Seed from data.js if kv_store.site_meta is empty
if (!getKv($pdo, 'site_meta') && file_exists($rootDir . '/data.js')) {
    $rawJs = file_get_contents($rootDir . '/data.js');
    $pos = strpos($rawJs, '{');
    $endPos = strrpos($rawJs, '}');
    if ($pos !== false && $endPos !== false) {
        $jsonPart = substr($rawJs, $pos, $endPos - $pos + 1);
        $parsed = json_decode($jsonPart, true);
        if (is_array($parsed)) {
            setKv($pdo, 'site_meta', [
                'brand' => $parsed['brand'] ?? [],
                'about' => $parsed['about'] ?? [],
                'contact' => $parsed['contact'] ?? [],
                'ui' => $parsed['ui'] ?? [],
                'divisions' => $parsed['divisions'] ?? [],
                'services' => $parsed['services'] ?? [],
                'projectCategories' => $parsed['projectCategories'] ?? []
            ]);
            $cnt = (int)$pdo->query("SELECT COUNT(*) FROM projects")->fetchColumn();
            if ($cnt === 0 && !empty($parsed['projects'])) {
                $ins = $pdo->prepare("
                  INSERT INTO projects (id, title_ar, title_en, location_ar, location_en, category, sector_ar, sector_en, divisions_ar, divisions_en, desc_ar, desc_en, images_json, video, video_duration, completed, pinned, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                $now = (int)(microtime(true) * 1000);
                foreach ($parsed['projects'] as $idx => $p) {
                    $imgs = array_slice(array_values(array_filter($p['images'] ?? [])), 0, 4);
                    $ins->execute([
                        $p['id'] ?? ('proj-' . $now . '-' . $idx),
                        $p['titleAr'] ?? 'مشروع منفذ',
                        $p['titleEn'] ?? '',
                        $p['locationAr'] ?? '',
                        $p['locationEn'] ?? '',
                        $p['category'] ?? 'residential',
                        $p['sectorAr'] ?? '',
                        $p['sectorEn'] ?? '',
                        $p['divisionsAr'] ?? '',
                        $p['divisionsEn'] ?? '',
                        $p['descAr'] ?? '',
                        $p['descEn'] ?? '',
                        json_encode($imgs, JSON_UNESCAPED_UNICODE),
                        $p['video'] ?? '',
                        (float)($p['videoDuration'] ?? 0),
                        (!isset($p['completed']) || $p['completed'] !== false) ? 1 : 0,
                        $idx < 3 ? 1 : 0,
                        $now - ($idx * 1000)
                    ]);
                }
            }
        }
    }
}

function isAuth(PDO $pdo): bool {
    $hdr = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (!str_starts_with($hdr, 'Bearer ')) return false;
    $tok = trim(substr($hdr, 7));
    if ($tok === '') return false;
    $st = $pdo->prepare("SELECT expires_at FROM sessions WHERE token = ?");
    $st->execute([$tok]);
    $row = $st->fetch();
    if (!$row || time() > (int)$row['expires_at']) return false;
    return true;
}

function rowToProject(array $r): array {
    $imgs = json_decode($r['images_json'] ?? '[]', true);
    if (!is_array($imgs)) $imgs = [];
    return [
        'id' => $r['id'],
        'titleAr' => $r['title_ar'],
        'titleEn' => ($r['title_en'] !== '') ? $r['title_en'] : $r['title_ar'],
        'rawTitleEn' => $r['title_en'] ?? '',
        'locationAr' => $r['location_ar'],
        'locationEn' => ($r['location_en'] !== '') ? $r['location_en'] : $r['location_ar'],
        'rawLocationEn' => $r['location_en'] ?? '',
        'category' => $r['category'],
        'sectorAr' => $r['sector_ar'],
        'sectorEn' => ($r['sector_en'] !== '') ? $r['sector_en'] : $r['sector_ar'],
        'rawSectorEn' => $r['sector_en'] ?? '',
        'divisionsAr' => $r['divisions_ar'],
        'divisionsEn' => ($r['divisions_en'] !== '') ? $r['divisions_en'] : $r['divisions_ar'],
        'rawDivisionsEn' => $r['divisions_en'] ?? '',
        'descAr' => $r['desc_ar'],
        'descEn' => ($r['desc_en'] !== '') ? $r['desc_en'] : $r['desc_ar'],
        'rawDescEn' => $r['desc_en'] ?? '',
        'images' => array_slice(array_values(array_filter($imgs)), 0, 4),
        'video' => $r['video'] ?? '',
        'videoDuration' => (float)($r['video_duration'] ?? 0),
        'completed' => ((int)$r['completed'] === 1),
        'pinned' => ((int)$r['pinned'] === 1),
        'createdAt' => (int)$r['created_at']
    ];
}

function send(int $code, array $payload): never {
    http_response_code($code);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

$route  = $_GET['route'] ?? parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'];

$totalProjects     = fn() => (int)$pdo->query("SELECT COUNT(*) FROM projects")->fetchColumn();
$completedProjects = fn() => (int)$pdo->query("SELECT COUNT(*) FROM projects WHERE completed = 1")->fetchColumn();

if ($route === '/api/status' && $method === 'GET') {
    $newLeads = (int)$pdo->query("SELECT COUNT(*) FROM leads WHERE status = 'new'")->fetchColumn();
    send(200, [
        'ok' => true,
        'engine' => 'hostinger-php-sqlite',
        'authenticated' => isAuth($pdo),
        'totalProjects' => $totalProjects(),
        'completedProjects' => $completedProjects(),
        'newLeads' => $newLeads
    ]);
}

if ($route === '/api/login' && $method === 'POST') {
    $body = json_decode(file_get_contents('php://input'), true) ?? [];
    $auth = getKv($pdo, 'php_auth');
    if ($auth && password_verify((string)($body['password'] ?? ''), $auth['hash'])) {
        $tok = bin2hex(random_bytes(32));
        $pdo->prepare("INSERT INTO sessions (token, expires_at) VALUES (?, ?)")->execute([$tok, time() + 86400 * 14]);
        send(200, ['ok' => true, 'token' => $tok]);
    }
    send(401, ['ok' => false, 'error' => 'كلمة المرور غير صحيحة']);
}

if ($route === '/api/password' && $method === 'POST') {
    if (!isAuth($pdo)) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    $body = json_decode(file_get_contents('php://input'), true) ?? [];
    $nw = trim((string)($body['newPassword'] ?? ''));
    if (strlen($nw) < 4) send(400, ['ok' => false, 'error' => 'كلمة المرور قصيرة جداً']);
    setKv($pdo, 'php_auth', ['hash' => password_hash($nw, PASSWORD_DEFAULT)]);
    send(200, ['ok' => true]);
}

if ($route === '/api/bootstrap' && $method === 'GET') {
    $meta = getKv($pdo, 'site_meta') ?? [];
    $limit = min(48, max(1, (int)($_GET['limit'] ?? 9)));
    $st = $pdo->prepare("SELECT * FROM projects ORDER BY pinned DESC, created_at DESC LIMIT ?");
    $st->bindValue(1, $limit, PDO::PARAM_INT);
    $st->execute();
    $rows = $st->fetchAll();

    $catCounts = ['all' => $totalProjects()];
    foreach ($pdo->query("SELECT category, COUNT(*) AS cnt FROM projects GROUP BY category") as $cr) {
        $catCounts[$cr['category']] = (int)$cr['cnt'];
    }

    send(200, [
        'ok' => true,
        'meta' => $meta,
        'stats' => ['totalProjects' => $catCounts['all'], 'completedProjects' => $completedProjects()],
        'categoryCounts' => $catCounts,
        'projectsPage' => [
            'items' => array_map('rowToProject', $rows),
            'page' => 1,
            'limit' => $limit,
            'total' => $catCounts['all'],
            'hasMore' => $catCounts['all'] > count($rows)
        ]
    ]);
}

if ($route === '/api/data' && $method === 'GET') {
    $meta = getKv($pdo, 'site_meta') ?? [];
    $rows = $pdo->query("SELECT * FROM projects ORDER BY pinned DESC, created_at DESC")->fetchAll();
    $meta['projects'] = array_map('rowToProject', $rows);
    send(200, ['ok' => true, 'data' => $meta]);
}

if ($route === '/api/meta' && $method === 'POST') {
    if (!isAuth($pdo)) send(401, ['ok' => false, 'error' => 'يرجى تسجيل الدخول']);
    $body = json_decode(file_get_contents('php://input'), true) ?? [];
    $cur = getKv($pdo, 'site_meta') ?? [];
    $updated = [
        'brand' => $body['brand'] ?? ($cur['brand'] ?? []),
        'about' => $body['about'] ?? ($cur['about'] ?? []),
        'contact' => $body['contact'] ?? ($cur['contact'] ?? []),
        'ui' => $cur['ui'] ?? [],
        'divisions' => isset($body['divisions']) && is_array($body['divisions']) ? $body['divisions'] : ($cur['divisions'] ?? []),
        'services' => isset($body['services']) && is_array($body['services']) ? $body['services'] : ($cur['services'] ?? []),
        'projectCategories' => isset($body['projectCategories']) && is_array($body['projectCategories']) ? $body['projectCategories'] : ($cur['projectCategories'] ?? [])
    ];
    foreach ($updated['divisions'] as $i => &$d) {
        $d['num'] = str_pad((string)($i + 1), 2, '0', STR_PAD_LEFT);
    }
    setKv($pdo, 'site_meta', $updated);
    send(200, ['ok' => true, 'meta' => $updated, 'stats' => ['totalProjects' => $totalProjects(), 'completedProjects' => $completedProjects()]]);
}

if ($route === '/api/projects' && $method === 'GET') {
    $page  = max(1, (int)($_GET['page'] ?? 1));
    $limit = min(60, max(1, (int)($_GET['limit'] ?? 9)));
    $cat   = trim((string)($_GET['category'] ?? 'all'));
    $q     = trim((string)($_GET['q'] ?? ''));

    $where = [];
    $params = [];
    if ($cat !== '' && $cat !== 'all') {
        $where[] = "category = ?";
        $params[] = $cat;
    }
    if ($q !== '') {
        $where[] = "(title_ar LIKE ? OR title_en LIKE ? OR location_ar LIKE ? OR location_en LIKE ? OR divisions_ar LIKE ? OR sector_ar LIKE ?)";
        $like = "%$q%";
        array_push($params, $like, $like, $like, $like, $like, $like);
    }
    $wSql = count($where) ? ('WHERE ' . implode(' AND ', $where)) : '';

    $cntSt = $pdo->prepare("SELECT COUNT(*) FROM projects $wSql");
    $cntSt->execute($params);
    $total = (int)$cntSt->fetchColumn();
    $offset = ($page - 1) * $limit;

    $st = $pdo->prepare("SELECT * FROM projects $wSql ORDER BY pinned DESC, created_at DESC LIMIT $limit OFFSET $offset");
    $st->execute($params);
    $rows = $st->fetchAll();

    send(200, [
        'ok' => true,
        'items' => array_map('rowToProject', $rows),
        'page' => $page,
        'limit' => $limit,
        'total' => $total,
        'totalPages' => max(1, (int)ceil($total / $limit)),
        'hasMore' => ($offset + count($rows)) < $total,
        'completedTotal' => $completedProjects()
    ]);
}

if ($route === '/api/projects' && $method === 'POST') {
    if (!isAuth($pdo)) send(401, ['ok' => false, 'error' => 'يرجى تسجيل الدخول']);
    $p = json_decode(file_get_contents('php://input'), true) ?? [];
    $id = trim((string)($p['id'] ?? ('proj-' . (int)(microtime(true) * 1000) . '-' . bin2hex(random_bytes(2)))));
    $titleAr = trim((string)($p['titleAr'] ?? ''));
    if ($titleAr === '') send(400, ['ok' => false, 'error' => 'اسم المشروع بالعربي مطلوب']);

    $imgs = array_slice(array_values(array_filter($p['images'] ?? [])), 0, 4);
    $video = trim((string)($p['video'] ?? ''));
    $dur = (float)($p['videoDuration'] ?? 0);
    if ($video !== '' && $dur > 50.5) {
        send(400, ['ok' => false, 'error' => 'مدة الفيديو تتجاوز الحد المسموح (50 ثانية كحد أقصى)']);
    }

    $ex = $pdo->prepare("SELECT created_at FROM projects WHERE id = ?");
    $ex->execute([$id]);
    $exRow = $ex->fetch();
    $createdAt = $exRow ? (int)$exRow['created_at'] : (int)(microtime(true) * 1000);

    $pdo->prepare("
      INSERT INTO projects (id, title_ar, title_en, location_ar, location_en, category, sector_ar, sector_en, divisions_ar, divisions_en, desc_ar, desc_en, images_json, video, video_duration, completed, pinned, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title_ar=excluded.title_ar, title_en=excluded.title_en, location_ar=excluded.location_ar, location_en=excluded.location_en,
        category=excluded.category, sector_ar=excluded.sector_ar, sector_en=excluded.sector_en, divisions_ar=excluded.divisions_ar,
        divisions_en=excluded.divisions_en, desc_ar=excluded.desc_ar, desc_en=excluded.desc_en, images_json=excluded.images_json,
        video=excluded.video, video_duration=excluded.video_duration, completed=excluded.completed, pinned=excluded.pinned
    ")->execute([
        $id, $titleAr,
        trim((string)($p['rawTitleEn'] ?? $p['titleEn'] ?? '')),
        trim((string)($p['locationAr'] ?? '')),
        trim((string)($p['rawLocationEn'] ?? $p['locationEn'] ?? '')),
        trim((string)($p['category'] ?? 'residential')),
        trim((string)($p['sectorAr'] ?? '')),
        trim((string)($p['rawSectorEn'] ?? $p['sectorEn'] ?? '')),
        trim((string)($p['divisionsAr'] ?? '')),
        trim((string)($p['rawDivisionsEn'] ?? $p['divisionsEn'] ?? '')),
        trim((string)($p['descAr'] ?? '')),
        trim((string)($p['rawDescEn'] ?? $p['descEn'] ?? '')),
        json_encode($imgs, JSON_UNESCAPED_UNICODE),
        $video, $dur,
        (isset($p['completed']) && $p['completed'] === false) ? 0 : 1,
        !empty($p['pinned']) ? 1 : 0,
        $createdAt
    ]);

    $st = $pdo->prepare("SELECT * FROM projects WHERE id = ?");
    $st->execute([$id]);
    send(200, ['ok' => true, 'project' => rowToProject($st->fetch()), 'totalProjects' => $totalProjects(), 'completedProjects' => $completedProjects()]);
}

if ($route === '/api/projects/delete' && $method === 'POST') {
    if (!isAuth($pdo)) send(401, ['ok' => false, 'error' => 'يرجى تسجيل الدخول']);
    $b = json_decode(file_get_contents('php://input'), true) ?? [];
    $pdo->prepare("DELETE FROM projects WHERE id = ?")->execute([(string)($b['id'] ?? '')]);
    send(200, ['ok' => true, 'totalProjects' => $totalProjects(), 'completedProjects' => $completedProjects()]);
}

if ($route === '/api/upload-chunk' && $method === 'POST') {
    if (!isAuth($pdo)) send(401, ['ok' => false, 'error' => 'يرجى تسجيل الدخول']);
    $uploadId    = preg_replace('/[^a-zA-Z0-9_-]/', '', $_SERVER['HTTP_X_UPLOAD_ID'] ?? '');
    $chunkIndex  = (int)($_SERVER['HTTP_X_CHUNK_INDEX'] ?? 0);
    $totalChunks = (int)($_SERVER['HTTP_X_TOTAL_CHUNKS'] ?? 1);
    $origName    = rawurldecode($_SERVER['HTTP_X_FILENAME'] ?? 'media.bin');
    $ext         = strtolower('.' . pathinfo($origName, PATHINFO_EXTENSION));

    $allowedImg = ['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg'];
    $allowedVid = ['.mp4', '.webm', '.mov', '.ogg'];
    $isImg = in_array($ext, $allowedImg, true);
    $isVid = in_array($ext, $allowedVid, true);
    if (!$isImg && !$isVid) send(400, ['ok' => false, 'error' => 'صيغة الملف غير مدعومة']);

    $tempFile = $chunksDir . '/' . $uploadId . '.part';
    if ($chunkIndex === 0 && file_exists($tempFile)) unlink($tempFile);

    $rawChunk = file_get_contents('php://input');
    file_put_contents($tempFile, $rawChunk, FILE_APPEND);

    if ($chunkIndex + 1 < $totalChunks) {
        send(200, ['ok' => true, 'partial' => true, 'chunkIndex' => $chunkIndex]);
    }

    $safeBase = substr(preg_replace('/[^a-zA-Z0-9_-]/', '-', pathinfo($origName, PATHINFO_FILENAME)), 0, 36) ?: 'file';
    $finalName = time() . '-' . bin2hex(random_bytes(4)) . '-' . $safeBase . $ext;
    rename($tempFile, $uploadsDir . '/' . $finalName);

    send(200, [
        'ok' => true,
        'partial' => false,
        'type' => $isVid ? 'video' : 'image',
        'url' => 'assets/uploads/' . $finalName
    ]);
}

if ($route === '/api/leads' && $method === 'POST') {
    $b = json_decode(file_get_contents('php://input'), true) ?? [];
    $name = trim((string)($b['name'] ?? ''));
    $phone = trim((string)($b['phone'] ?? ''));
    if ($name === '' || $phone === '') send(400, ['ok' => false, 'error' => 'الاسم ورقم الهاتف مطلوبان']);
    $pdo->prepare("INSERT INTO leads (name, phone, division, location, notes, status, created_at) VALUES (?, ?, ?, ?, ?, 'new', ?)")
        ->execute([$name, $phone, trim((string)($b['division'] ?? '')), trim((string)($b['location'] ?? '')), trim((string)($b['notes'] ?? '')), gmdate('c')]);
    send(200, ['ok' => true]);
}

if ($route === '/api/leads' && $method === 'GET') {
    if (!isAuth($pdo)) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    $rows = $pdo->query("SELECT * FROM leads ORDER BY id DESC LIMIT 200")->fetchAll();
    send(200, ['ok' => true, 'items' => $rows]);
}

if ($route === '/api/leads/status' && $method === 'POST') {
    if (!isAuth($pdo)) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    $b = json_decode(file_get_contents('php://input'), true) ?? [];
    if (($b['action'] ?? '') === 'delete') {
        $pdo->prepare("DELETE FROM leads WHERE id = ?")->execute([(int)($b['id'] ?? 0)]);
    } else {
        $pdo->prepare("UPDATE leads SET status = ? WHERE id = ?")->execute([(string)($b['status'] ?? 'contacted'), (int)($b['id'] ?? 0)]);
    }
    send(200, ['ok' => true]);
}

send(404, ['ok' => false, 'error' => 'Unknown route']);
