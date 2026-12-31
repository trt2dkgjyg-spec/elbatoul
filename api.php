<?php
/**
 * El-Batoul Hostinger Production Backend (PHP 8+ & PDO SQLite)
 * Zero-configuration deployment for Hostinger Business Web Hosting (public_html).
 * Mirrors server.js 1:1: Paginated 500+ projects, 2MB chunked video/photo uploads, Leads Inbox.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Upload-Id, X-Chunk-Index, X-Total-Chunks, X-Filename');
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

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
    start_date TEXT DEFAULT '',
    end_date TEXT DEFAULT '',
    completed INTEGER DEFAULT 1,
    pinned INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_proj_cat ON projects(category);
  CREATE INDEX IF NOT EXISTS idx_proj_pin ON projects(pinned DESC, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_proj_sort ON projects(sort_order ASC, pinned DESC, created_at DESC);
  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT DEFAULT '',
    division TEXT DEFAULT '',
    location TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    admin_note TEXT DEFAULT '',
    channel TEXT DEFAULT 'whatsapp',
    status TEXT DEFAULT 'new',
    ip_hash TEXT DEFAULT '',
    updated_at TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    username TEXT DEFAULT 'admin',
    role TEXT DEFAULT 'superadmin',
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_username TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    actor_role TEXT DEFAULT 'editor',
    action_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
");

// Safe SQLite migrations for existing databases
$projCols = [];
foreach ($pdo->query("PRAGMA table_info(projects)") as $col) {
    $projCols[$col['name']] = true;
}
if (!isset($projCols['start_date'])) $pdo->exec("ALTER TABLE projects ADD COLUMN start_date TEXT DEFAULT ''");
if (!isset($projCols['end_date'])) $pdo->exec("ALTER TABLE projects ADD COLUMN end_date TEXT DEFAULT ''");

$leadCols = [];
foreach ($pdo->query("PRAGMA table_info(leads)") as $col) {
    $leadCols[$col['name']] = true;
}
if (!isset($leadCols['email'])) $pdo->exec("ALTER TABLE leads ADD COLUMN email TEXT DEFAULT ''");
if (!isset($leadCols['channel'])) $pdo->exec("ALTER TABLE leads ADD COLUMN channel TEXT DEFAULT 'whatsapp'");
if (!isset($leadCols['admin_note'])) $pdo->exec("ALTER TABLE leads ADD COLUMN admin_note TEXT DEFAULT ''");
if (!isset($leadCols['updated_at'])) $pdo->exec("ALTER TABLE leads ADD COLUMN updated_at TEXT DEFAULT ''");
if (!isset($leadCols['ip_hash'])) $pdo->exec("ALTER TABLE leads ADD COLUMN ip_hash TEXT DEFAULT ''");

$sessCols = [];
foreach ($pdo->query("PRAGMA table_info(sessions)") as $col) {
    $sessCols[$col['name']] = true;
}
if (!isset($sessCols['username'])) $pdo->exec("ALTER TABLE sessions ADD COLUMN username TEXT DEFAULT 'admin'");
if (!isset($sessCols['role'])) $pdo->exec("ALTER TABLE sessions ADD COLUMN role TEXT DEFAULT 'superadmin'");

function logActivity(PDO $pdo, ?array $user, string $actionType, string $summary): void {
    try {
        $uname = (string)($user['username'] ?? 'admin');
        $dname = (string)($user['displayName'] ?? $uname);
        $role  = (string)($user['role'] ?? 'editor');
        $pdo->prepare("INSERT INTO activity_log (actor_username, actor_name, actor_role, action_type, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)")
            ->execute([$uname, $dname, $role, $actionType, mb_substr($summary, 0, 300), gmdate('c')]);
        $pdo->exec("DELETE FROM activity_log WHERE id NOT IN (SELECT id FROM activity_log ORDER BY id DESC LIMIT 200)");
    } catch (Throwable $e) {
        // non-fatal
    }
}

function extractUploadBasename(string $urlStr): string {
    $raw = ltrim(trim($urlStr), '/');
    if (!str_starts_with($raw, 'assets/uploads/')) return '';
    $name = substr($raw, strlen('assets/uploads/'));
    $name = explode('#', explode('?', $name)[0])[0];
    if ($name === '' || str_contains($name, '..') || str_contains($name, '/') || str_contains($name, '\\')) return '';
    return preg_match('/^[a-zA-Z0-9._-]+$/', $name) ? $name : '';
}

function collectMetaUploadUrls(mixed $meta): array {
    $urls = [];
    if (!is_array($meta)) return $urls;
    if (!empty($meta['about']['image'])) $urls[] = (string)$meta['about']['image'];
    if (!empty($meta['heroSlides']) && is_array($meta['heroSlides'])) {
        foreach ($meta['heroSlides'] as $s) {
            if (!empty($s['image'])) $urls[] = (string)$s['image'];
        }
    }
    if (!empty($meta['divisions']) && is_array($meta['divisions'])) {
        foreach ($meta['divisions'] as $d) {
            if (!is_array($d)) continue;
            if (!empty($d['cover'])) $urls[] = (string)$d['cover'];
            if (!empty($d['works']) && is_array($d['works'])) {
                foreach ($d['works'] as $w) {
                    if (!empty($w['image'])) $urls[] = (string)$w['image'];
                }
            }
        }
    }
    return $urls;
}

function getReferencedUploadFiles(PDO $pdo): array {
    $active = [];
    $addUrl = function (string $u) use (&$active) {
        $base = extractUploadBasename($u);
        if ($base !== '') $active[$base] = true;
    };
    foreach (collectMetaUploadUrls(getKv($pdo, 'site_meta')) as $u) {
        $addUrl($u);
    }
    foreach ($pdo->query("SELECT images_json, video FROM projects") as $r) {
        $imgs = json_decode($r['images_json'] ?? '[]', true);
        if (is_array($imgs)) {
            foreach ($imgs as $u) $addUrl((string)$u);
        }
        if (!empty($r['video'])) $addUrl((string)$r['video']);
    }
    return $active;
}

function cleanupUnreferencedCandidates(PDO $pdo, string $uploadsDir, array $candidateUrls): int {
    $bases = [];
    foreach ($candidateUrls as $u) {
        $b = extractUploadBasename((string)$u);
        if ($b !== '') $bases[$b] = true;
    }
    if (empty($bases)) return 0;
    $active = getReferencedUploadFiles($pdo);
    $deleted = 0;
    foreach (array_keys($bases) as $name) {
        if (isset($active[$name])) continue;
        $fp = $uploadsDir . '/' . $name;
        if (is_file($fp) && @unlink($fp)) $deleted++;
    }
    return $deleted;
}

function hashPbkdf2(string $pw, string $salt): string {
    return hash_pbkdf2('sha256', $pw, $salt, 100000, 64);
}

function verifyPasswordRecord(string $pw, ?array $rec): bool {
    if (!$rec || empty($rec['hash']) || empty($rec['salt'])) return false;
    $attempt = hashPbkdf2($pw, (string)$rec['salt']);
    return hash_equals((string)$rec['hash'], $attempt);
}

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

if (!getKv($pdo, 'admins_v2')) {
    $salt = bin2hex(random_bytes(16));
    setKv($pdo, 'admins_v2', [[
        'id' => 'admin-1',
        'username' => 'admin',
        'displayName' => 'الأدمن الرئيسي',
        'role' => 'superadmin',
        'algo' => 'pbkdf2',
        'salt' => $salt,
        'hash' => hashPbkdf2('elbatoul2026', $salt),
        'createdAt' => gmdate('c')
    ]]);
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
            $seedDivs = $parsed['divisions'] ?? [];
            $seedSlides = [];
            $seedMarquee = [];
            foreach (array_slice($seedDivs, 0, 5) as $si => $sd) {
                $seedSlides[] = [
                    'id' => 'slide-' . ($si + 1),
                    'image' => $sd['cover'] ?? '',
                    'titleAr' => $sd['titleAr'] ?? '',
                    'titleEn' => $sd['titleEn'] ?? ''
                ];
            }
            foreach ($seedDivs as $mi => $md) {
                $seedMarquee[] = [
                    'id' => 'mq-' . ($mi + 1),
                    'textAr' => $md['titleAr'] ?? '',
                    'textEn' => $md['titleEn'] ?? ($md['titleAr'] ?? '')
                ];
            }
            setKv($pdo, 'site_meta', [
                'brand' => $parsed['brand'] ?? [],
                'about' => $parsed['about'] ?? [],
                'contact' => $parsed['contact'] ?? [],
                'ui' => $parsed['ui'] ?? [],
                'heroSlides' => $seedSlides,
                'marqueeItems' => $seedMarquee,
                'divisions' => $seedDivs,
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

$existingSiteMeta = getKv($pdo, 'site_meta');
if (is_array($existingSiteMeta)) {
    $dirtyMeta = false;
    $seedDivs = is_array($existingSiteMeta['divisions'] ?? null) ? $existingSiteMeta['divisions'] : [];
    if (empty($existingSiteMeta['heroSlides']) || !is_array($existingSiteMeta['heroSlides'])) {
        $seedSlides = [];
        foreach (array_slice($seedDivs, 0, 5) as $si => $sd) {
            $seedSlides[] = [
                'id' => 'slide-' . ($si + 1),
                'image' => $sd['cover'] ?? '',
                'titleAr' => $sd['titleAr'] ?? '',
                'titleEn' => $sd['titleEn'] ?? ''
            ];
        }
        $existingSiteMeta['heroSlides'] = $seedSlides;
        $dirtyMeta = true;
    }
    if (empty($existingSiteMeta['marqueeItems']) || !is_array($existingSiteMeta['marqueeItems'])) {
        $seedMq = [];
        foreach ($seedDivs as $mi => $md) {
            $seedMq[] = [
                'id' => 'mq-' . ($mi + 1),
                'textAr' => $md['titleAr'] ?? '',
                'textEn' => $md['titleEn'] ?? ($md['titleAr'] ?? '')
            ];
        }
        $existingSiteMeta['marqueeItems'] = $seedMq;
        $dirtyMeta = true;
    }
    if ($dirtyMeta) setKv($pdo, 'site_meta', $existingSiteMeta);
}

function getAdmins(PDO $pdo): array {
    $list = getKv($pdo, 'admins_v2');
    return is_array($list) ? $list : [];
}

function getBearerToken(): string {
    $hdr = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    return str_starts_with($hdr, 'Bearer ') ? trim(substr($hdr, 7)) : '';
}

function getSessionUser(PDO $pdo): ?array {
    $tok = getBearerToken();
    if ($tok === '') return null;
    $st = $pdo->prepare("SELECT token, username, role, expires_at FROM sessions WHERE token = ?");
    $st->execute([$tok]);
    $row = $st->fetch();
    if (!$row) return null;
    if (time() > (int)$row['expires_at']) {
        $pdo->prepare("DELETE FROM sessions WHERE token = ?")->execute([$tok]);
        return null;
    }
    foreach (getAdmins($pdo) as $a) {
        if (($a['username'] ?? '') === $row['username']) {
            return [
                'token' => $tok,
                'id' => $a['id'],
                'username' => $a['username'],
                'displayName' => $a['displayName'] ?? $a['username'],
                'role' => $a['role'] ?? 'editor'
            ];
        }
    }
    return [
        'token' => $tok,
        'id' => '',
        'username' => $row['username'],
        'displayName' => $row['username'],
        'role' => $row['role'] ?? 'editor'
    ];
}

function isAuth(PDO $pdo): bool {
    return getSessionUser($pdo) !== null;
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
        'startDate' => $r['start_date'] ?? '',
        'endDate' => $r['end_date'] ?? '',
        'completed' => ((int)$r['completed'] === 1),
        'pinned' => ((int)$r['pinned'] === 1),
        'sortOrder' => (int)($r['sort_order'] ?? 0),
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
    $user = getSessionUser($pdo);
    $newLeads = (int)$pdo->query("SELECT COUNT(*) FROM leads WHERE status = 'new'")->fetchColumn();
    send(200, [
        'ok' => true,
        'engine' => 'hostinger-php-sqlite',
        'authenticated' => $user !== null,
        'user' => $user ? ['id' => $user['id'], 'username' => $user['username'], 'displayName' => $user['displayName'], 'role' => $user['role']] : null,
        'totalProjects' => $totalProjects(),
        'completedProjects' => $completedProjects(),
        'newLeads' => $newLeads
    ]);
}

if ($route === '/api/login' && $method === 'POST') {
    $body = json_decode(file_get_contents('php://input'), true) ?? [];
    $username = strtolower(trim((string)($body['username'] ?? 'admin'))) ?: 'admin';
    $password = (string)($body['password'] ?? '');
    foreach (getAdmins($pdo) as $a) {
        if (strtolower((string)($a['username'] ?? '')) === $username && verifyPasswordRecord($password, $a)) {
            $tok = bin2hex(random_bytes(32));
            $pdo->prepare("INSERT INTO sessions (token, username, role, expires_at) VALUES (?, ?, ?, ?)")
                ->execute([$tok, $a['username'], $a['role'] ?? 'editor', time() + 86400 * 14]);
            logActivity($pdo, ['username' => $a['username'], 'displayName' => $a['displayName'] ?? $a['username'], 'role' => $a['role'] ?? 'editor'], 'login', 'تسجيل دخول إلى لوحة الإدارة');
            send(200, [
                'ok' => true,
                'token' => $tok,
                'user' => ['id' => $a['id'], 'username' => $a['username'], 'displayName' => $a['displayName'] ?? $a['username'], 'role' => $a['role'] ?? 'editor']
            ]);
        }
    }
    send(401, ['ok' => false, 'error' => 'اسم المستخدم أو كلمة المرور غير صحيحة']);
}

if ($route === '/api/logout' && $method === 'POST') {
    $tok = getBearerToken();
    if ($tok !== '') $pdo->prepare("DELETE FROM sessions WHERE token = ?")->execute([$tok]);
    send(200, ['ok' => true]);
}

if ($route === '/api/password' && $method === 'POST') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    $body = json_decode(file_get_contents('php://input'), true) ?? [];
    $admins = getAdmins($pdo);
    $idx = -1;
    foreach ($admins as $i => $a) {
        if ($a['id'] === $session['id'] || $a['username'] === $session['username']) { $idx = $i; break; }
    }
    if ($idx === -1) send(404, ['ok' => false, 'error' => 'لم يتم العثور على الحساب']);

    $curPw = (string)($body['currentPassword'] ?? '');
    $newPw = trim((string)($body['newPassword'] ?? ''));
    $newUsername = array_key_exists('username', $body) ? strtolower(trim((string)$body['username'])) : $admins[$idx]['username'];
    $newDisplay = array_key_exists('displayName', $body) ? trim((string)$body['displayName']) : $admins[$idx]['displayName'];

    if (!verifyPasswordRecord($curPw, $admins[$idx])) send(400, ['ok' => false, 'error' => 'كلمة المرور الحالية غير صحيحة']);
    if ($newDisplay === '') send(400, ['ok' => false, 'error' => 'يرجى كتابة الاسم المعروض']);
    if (strlen($newUsername) < 3 || !preg_match('/^[a-z0-9_.-]+$/', $newUsername)) {
        send(400, ['ok' => false, 'error' => 'اسم المستخدم يجب أن يكون 3 أحرف إنجليزية أو أرقام على الأقل']);
    }
    foreach ($admins as $i => $a) {
        if ($i !== $idx && strtolower((string)($a['username'] ?? '')) === $newUsername) {
            send(400, ['ok' => false, 'error' => 'اسم المستخدم مستخدم بالفعل لحساب آخر']);
        }
    }
    if ($newPw !== '' && strlen($newPw) < 4) send(400, ['ok' => false, 'error' => 'كلمة المرور الجديدة يجب أن تكون 4 خانات على الأقل']);

    $oldUsername = $admins[$idx]['username'];
    $admins[$idx]['displayName'] = $newDisplay;
    $admins[$idx]['username'] = $newUsername;
    if ($newPw !== '') {
        $salt = bin2hex(random_bytes(16));
        $admins[$idx]['algo'] = 'pbkdf2';
        $admins[$idx]['salt'] = $salt;
        $admins[$idx]['hash'] = hashPbkdf2($newPw, $salt);
    }
    setKv($pdo, 'admins_v2', $admins);
    if ($oldUsername !== $newUsername) {
        $pdo->prepare("UPDATE sessions SET username = ? WHERE username = ?")->execute([$newUsername, $oldUsername]);
    }
    logActivity($pdo, ['username' => $newUsername, 'displayName' => $newDisplay, 'role' => $admins[$idx]['role'] ?? 'editor'], 'profile', 'تحديث بيانات الحساب الشخصي');
    send(200, ['ok' => true, 'user' => ['id' => $admins[$idx]['id'], 'username' => $admins[$idx]['username'], 'displayName' => $admins[$idx]['displayName'], 'role' => $admins[$idx]['role']]]);
}

if ($route === '/api/admins' && $method === 'GET') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    if ($session['role'] !== 'superadmin') send(403, ['ok' => false, 'error' => 'هذا القسم مخصص للأدمن الرئيسي فقط']);
    $items = array_map(fn($a) => [
        'id' => $a['id'],
        'username' => $a['username'],
        'displayName' => $a['displayName'] ?? $a['username'],
        'role' => $a['role'] ?? 'editor',
        'createdAt' => $a['createdAt'] ?? ''
    ], getAdmins($pdo));
    send(200, ['ok' => true, 'items' => $items]);
}

if ($route === '/api/admins' && $method === 'POST') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    if ($session['role'] !== 'superadmin') send(403, ['ok' => false, 'error' => 'هذا القسم مخصص للأدمن الرئيسي فقط']);
    $body = json_decode(file_get_contents('php://input'), true) ?? [];
    $admins = getAdmins($pdo);
    $action = (string)($body['action'] ?? '');

    if ($action === 'create') {
        $username = strtolower(trim((string)($body['username'] ?? '')));
        $displayName = trim((string)($body['displayName'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $role = (($body['role'] ?? '') === 'superadmin') ? 'superadmin' : 'editor';
        if ($displayName === '') send(400, ['ok' => false, 'error' => 'الاسم المعروض مطلوب']);
        if (strlen($username) < 3 || !preg_match('/^[a-z0-9_.-]+$/', $username)) {
            send(400, ['ok' => false, 'error' => 'اسم المستخدم يجب أن يكون 3 أحرف إنجليزية/أرقام على الأقل']);
        }
        if (strlen($password) < 4) send(400, ['ok' => false, 'error' => 'كلمة المرور يجب أن تكون 4 خانات على الأقل']);
        foreach ($admins as $a) {
            if (strtolower((string)($a['username'] ?? '')) === $username) send(400, ['ok' => false, 'error' => 'اسم المستخدم مسجل مسبقاً']);
        }
        $salt = bin2hex(random_bytes(16));
        $admins[] = [
            'id' => 'admin-' . (int)(microtime(true) * 1000) . '-' . bin2hex(random_bytes(2)),
            'username' => $username,
            'displayName' => $displayName,
            'role' => $role,
            'algo' => 'pbkdf2',
            'salt' => $salt,
            'hash' => hashPbkdf2($password, $salt),
            'createdAt' => gmdate('c')
        ];
        setKv($pdo, 'admins_v2', $admins);
        logActivity($pdo, $session, 'admin_create', 'إضافة حساب مشرف: ' . $displayName . ' (@' . $username . ')');
        send(200, ['ok' => true]);
    }

    if ($action === 'delete') {
        $targetId = (string)($body['id'] ?? '');
        if ($targetId === $session['id']) send(400, ['ok' => false, 'error' => 'لا يمكنك حذف حسابك الحالي أثناء تسجيل الدخول']);
        $target = null;
        $superCount = 0;
        foreach ($admins as $a) {
            if (($a['role'] ?? '') === 'superadmin') $superCount++;
            if ($a['id'] === $targetId) $target = $a;
        }
        if (!$target) send(404, ['ok' => false, 'error' => 'الحساب غير موجود']);
        if (($target['role'] ?? '') === 'superadmin' && $superCount <= 1) {
            send(400, ['ok' => false, 'error' => 'لا يمكن حذف آخر حساب أدمن رئيسي']);
        }
        $next = array_values(array_filter($admins, fn($a) => $a['id'] !== $targetId));
        setKv($pdo, 'admins_v2', $next);
        $pdo->prepare("DELETE FROM sessions WHERE username = ?")->execute([$target['username']]);
        logActivity($pdo, $session, 'admin_delete', 'حذف حساب مشرف: @' . $target['username']);
        send(200, ['ok' => true]);
    }

    send(400, ['ok' => false, 'error' => 'عملية غير معروفة']);
}

if ($route === '/api/bootstrap' && $method === 'GET') {
    $meta = getKv($pdo, 'site_meta') ?? [];
    $limit = min(48, max(1, (int)($_GET['limit'] ?? 9)));
    $st = $pdo->prepare("SELECT * FROM projects ORDER BY sort_order ASC, pinned DESC, created_at DESC LIMIT ?");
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
    $rows = $pdo->query("SELECT * FROM projects ORDER BY sort_order ASC, pinned DESC, created_at DESC")->fetchAll();
    $meta['projects'] = array_map('rowToProject', $rows);
    send(200, ['ok' => true, 'data' => $meta]);
}

if ($route === '/api/meta' && $method === 'POST') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'يرجى تسجيل الدخول']);
    $body = json_decode(file_get_contents('php://input'), true) ?? [];
    $cur = getKv($pdo, 'site_meta') ?? [];
    $oldMetaUrls = collectMetaUploadUrls($cur);
    $updated = [
        'brand' => $body['brand'] ?? ($cur['brand'] ?? []),
        'about' => $body['about'] ?? ($cur['about'] ?? []),
        'contact' => $body['contact'] ?? ($cur['contact'] ?? []),
        'ui' => (isset($body['ui']) && is_array($body['ui'])) ? $body['ui'] : ($cur['ui'] ?? []),
        'heroSlides' => array_slice((isset($body['heroSlides']) && is_array($body['heroSlides'])) ? $body['heroSlides'] : ($cur['heroSlides'] ?? []), 0, 6),
        'marqueeItems' => (isset($body['marqueeItems']) && is_array($body['marqueeItems'])) ? $body['marqueeItems'] : ($cur['marqueeItems'] ?? []),
        'divisions' => isset($body['divisions']) && is_array($body['divisions']) ? $body['divisions'] : ($cur['divisions'] ?? []),
        'services' => isset($body['services']) && is_array($body['services']) ? $body['services'] : ($cur['services'] ?? []),
        'projectCategories' => isset($body['projectCategories']) && is_array($body['projectCategories']) ? $body['projectCategories'] : ($cur['projectCategories'] ?? [])
    ];
    if (is_array($updated['brand'])) {
        $updated['brand']['previousProjectsOffset'] = 0;
        $updated['brand']['customDivisionsCount'] = '';
        $updated['brand']['customYearsExperience'] = '';
    }
    foreach ($updated['divisions'] as $i => &$d) {
        $d['num'] = str_pad((string)($i + 1), 2, '0', STR_PAD_LEFT);
    }
    setKv($pdo, 'site_meta', $updated);
    cleanupUnreferencedCandidates($pdo, $uploadsDir, $oldMetaUrls);
    logActivity($pdo, $session, 'meta_update', 'تحديث إعدادات الموقع والأقسام');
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

    $st = $pdo->prepare("SELECT * FROM projects $wSql ORDER BY sort_order ASC, pinned DESC, created_at DESC LIMIT $limit OFFSET $offset");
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
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'يرجى تسجيل الدخول']);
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

    $startDate = trim((string)($p['startDate'] ?? ''));
    $endDate = trim((string)($p['endDate'] ?? ''));
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $endDate) && $endDate < $startDate) {
        send(400, ['ok' => false, 'error' => 'تاريخ الانتهاء لا يمكن أن يكون قبل تاريخ البدء']);
    }

    $ex = $pdo->prepare("SELECT created_at, sort_order, pinned, images_json, video FROM projects WHERE id = ?");
    $ex->execute([$id]);
    $exRow = $ex->fetch();
    $createdAt = $exRow ? (int)$exRow['created_at'] : (int)(microtime(true) * 1000);
    if (isset($p['sortOrder']) && is_numeric($p['sortOrder'])) {
        $sortOrder = (int)$p['sortOrder'];
    } elseif (!$exRow || (!empty($p['pinned']) && (int)($exRow['pinned'] ?? 0) !== 1)) {
        $minSort = (int)$pdo->query("SELECT COALESCE(MIN(sort_order), 1) FROM projects")->fetchColumn();
        $sortOrder = $minSort - 1;
    } else {
        $sortOrder = (int)($exRow['sort_order'] ?? 0);
    }

    $oldMediaUrls = [];
    if ($exRow) {
        $oldImgs = json_decode($exRow['images_json'] ?? '[]', true);
        if (is_array($oldImgs)) {
            foreach ($oldImgs as $u) $oldMediaUrls[] = (string)$u;
        }
        if (!empty($exRow['video'])) $oldMediaUrls[] = (string)$exRow['video'];
    }

    $pdo->prepare("
      INSERT INTO projects (id, title_ar, title_en, location_ar, location_en, category, sector_ar, sector_en, divisions_ar, divisions_en, desc_ar, desc_en, images_json, video, video_duration, start_date, end_date, completed, pinned, sort_order, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title_ar=excluded.title_ar, title_en=excluded.title_en, location_ar=excluded.location_ar, location_en=excluded.location_en,
        category=excluded.category, sector_ar=excluded.sector_ar, sector_en=excluded.sector_en, divisions_ar=excluded.divisions_ar,
        divisions_en=excluded.divisions_en, desc_ar=excluded.desc_ar, desc_en=excluded.desc_en, images_json=excluded.images_json,
        video=excluded.video, video_duration=excluded.video_duration, start_date=excluded.start_date, end_date=excluded.end_date,
        completed=excluded.completed, pinned=excluded.pinned, sort_order=excluded.sort_order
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
        $video, $dur, $startDate, $endDate,
        (isset($p['completed']) && $p['completed'] === false) ? 0 : 1,
        !empty($p['pinned']) ? 1 : 0,
        $sortOrder,
        $createdAt
    ]);

    if (!empty($oldMediaUrls)) cleanupUnreferencedCandidates($pdo, $uploadsDir, $oldMediaUrls);
    logActivity($pdo, $session, 'project_save', ($exRow ? 'تعديل مشروع: ' : 'إضافة مشروع جديد: ') . $titleAr);

    $st = $pdo->prepare("SELECT * FROM projects WHERE id = ?");
    $st->execute([$id]);
    send(200, ['ok' => true, 'project' => rowToProject($st->fetch()), 'totalProjects' => $totalProjects(), 'completedProjects' => $completedProjects()]);
}

if ($route === '/api/projects/reorder' && $method === 'POST') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'يرجى تسجيل الدخول']);
    $b = json_decode(file_get_contents('php://input'), true) ?? [];
    $orderedIds = array_values(array_filter(array_map(fn($x) => trim((string)$x), is_array($b['orderedIds'] ?? null) ? $b['orderedIds'] : [])));
    $startOrder = is_numeric($b['startOrder'] ?? null) ? (int)$b['startOrder'] : 0;
    if (empty($orderedIds)) send(400, ['ok' => false, 'error' => 'قائمة الترتيب فارغة']);
    $upd = $pdo->prepare("UPDATE projects SET sort_order = ? WHERE id = ?");
    $pdo->beginTransaction();
    try {
        foreach ($orderedIds as $idx => $pid) {
            $upd->execute([$startOrder + $idx, $pid]);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        send(500, ['ok' => false, 'error' => $e->getMessage()]);
    }
    logActivity($pdo, $session, 'project_reorder', 'إعادة ترتيب عرض المشاريع المنفذة');
    send(200, ['ok' => true]);
}

if ($route === '/api/projects/delete' && $method === 'POST') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'يرجى تسجيل الدخول']);
    $b = json_decode(file_get_contents('php://input'), true) ?? [];
    $targetId = (string)($b['id'] ?? '');
    $oldSt = $pdo->prepare("SELECT title_ar, images_json, video FROM projects WHERE id = ?");
    $oldSt->execute([$targetId]);
    $oldRow = $oldSt->fetch();
    $oldMediaUrls = [];
    if ($oldRow) {
        $oldImgs = json_decode($oldRow['images_json'] ?? '[]', true);
        if (is_array($oldImgs)) {
            foreach ($oldImgs as $u) $oldMediaUrls[] = (string)$u;
        }
        if (!empty($oldRow['video'])) $oldMediaUrls[] = (string)$oldRow['video'];
    }
    $pdo->prepare("DELETE FROM projects WHERE id = ?")->execute([$targetId]);
    if (!empty($oldMediaUrls)) cleanupUnreferencedCandidates($pdo, $uploadsDir, $oldMediaUrls);
    logActivity($pdo, $session, 'project_delete', 'حذف مشروع: ' . ($oldRow ? $oldRow['title_ar'] : $targetId));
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
    if (!empty($b['website_hp'])) send(200, ['ok' => true]);
    $name = mb_substr(trim((string)($b['name'] ?? '')), 0, 120);
    $phone = mb_substr(trim((string)($b['phone'] ?? '')), 0, 40);
    if ($name === '' || $phone === '') send(400, ['ok' => false, 'error' => 'الاسم ورقم الهاتف مطلوبان']);

    $forwarded = trim(explode(',', (string)($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''))[0]);
    $rawIp = $forwarded !== '' ? $forwarded : (string)($_SERVER['REMOTE_ADDR'] ?? 'local');
    $ipHash = substr(hash('sha256', $rawIp . ':elbatoul_rl'), 0, 24);
    $sinceIso = gmdate('c', time() - 300);
    $rlSt = $pdo->prepare("SELECT COUNT(*) FROM leads WHERE ip_hash = ? AND created_at >= ?");
    $rlSt->execute([$ipHash, $sinceIso]);
    if ((int)$rlSt->fetchColumn() >= 5) {
        send(429, ['ok' => false, 'error' => 'تم إرسال عدة طلبات متتالية، يرجى الانتظار قليلاً أو التواصل معنا هاتفياً']);
    }

    $ch = in_array($b['channel'] ?? '', ['whatsapp', 'gmail', 'direct'], true) ? $b['channel'] : 'whatsapp';
    $pdo->prepare("INSERT INTO leads (name, phone, email, division, location, notes, admin_note, channel, status, ip_hash, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, '', ?, 'new', ?, '', ?)")
        ->execute([
            $name,
            $phone,
            mb_substr(trim((string)($b['email'] ?? '')), 0, 120),
            mb_substr(trim((string)($b['division'] ?? '')), 0, 120),
            mb_substr(trim((string)($b['location'] ?? '')), 0, 160),
            mb_substr(trim((string)($b['notes'] ?? '')), 0, 2000),
            $ch,
            $ipHash,
            gmdate('c')
        ]);
    send(200, ['ok' => true]);
}

if ($route === '/api/leads' && $method === 'GET') {
    if (!isAuth($pdo)) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    $rows = $pdo->query("SELECT * FROM leads ORDER BY id DESC LIMIT 200")->fetchAll();
    send(200, ['ok' => true, 'items' => $rows]);
}

if ($route === '/api/leads/status' && $method === 'POST') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    $b = json_decode(file_get_contents('php://input'), true) ?? [];
    $id = (int)($b['id'] ?? 0);
    if ($id <= 0) send(400, ['ok' => false, 'error' => 'معرف الرسالة غير صالح']);
    if (($b['action'] ?? '') === 'delete') {
        $pdo->prepare("DELETE FROM leads WHERE id = ?")->execute([$id]);
        logActivity($pdo, $session, 'lead_delete', 'حذف رسالة العميل #' . $id);
    } else {
        $curSt = $pdo->prepare("SELECT status, admin_note FROM leads WHERE id = ?");
        $curSt->execute([$id]);
        $curRow = $curSt->fetch();
        if (!$curRow) send(404, ['ok' => false, 'error' => 'الرسالة غير موجودة']);
        $allowed = ['new', 'contacted', 'inspection', 'contracted'];
        $nextStatus = (isset($b['status']) && in_array((string)$b['status'], $allowed, true))
            ? (string)$b['status']
            : (string)($curRow['status'] ?? 'new');
        $nextNote = array_key_exists('adminNote', $b)
            ? mb_substr(trim((string)($b['adminNote'] ?? '')), 0, 1000)
            : (string)($curRow['admin_note'] ?? '');
        $pdo->prepare("UPDATE leads SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?")
            ->execute([$nextStatus, $nextNote, gmdate('c'), $id]);
        logActivity($pdo, $session, 'lead_update', 'تحديث متابعة طلب العميل #' . $id);
    }
    send(200, ['ok' => true]);
}

if ($route === '/api/system' && $method === 'GET') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    if (($session['role'] ?? '') !== 'superadmin') send(403, ['ok' => false, 'error' => 'هذا القسم مخصص للأدمن الرئيسي فقط']);

    $allowedImg = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'svg'];
    $allowedVid = ['mp4', 'webm', 'mov', 'ogg'];
    $active = getReferencedUploadFiles($pdo);
    $uploadsBytes = 0; $imageCount = 0; $videoCount = 0; $orphanCount = 0; $orphanBytes = 0;

    if (is_dir($uploadsDir)) {
        foreach (scandir($uploadsDir) ?: [] as $name) {
            if ($name === '.' || $name === '..') continue;
            $fp = $uploadsDir . '/' . $name;
            if (!is_file($fp)) continue;
            $sz = (int)filesize($fp);
            $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
            $uploadsBytes += $sz;
            if (in_array($ext, $allowedImg, true)) $imageCount++;
            elseif (in_array($ext, $allowedVid, true)) $videoCount++;
            if (!isset($active[$name])) {
                $orphanCount++;
                $orphanBytes += $sz;
            }
        }
    }

    $dbBytes = (is_file($dbFile) ? (int)filesize($dbFile) : 0) + (is_file($dbFile . '-wal') ? (int)filesize($dbFile . '-wal') : 0);
    $logs = $pdo->query("SELECT * FROM activity_log ORDER BY id DESC LIMIT 60")->fetchAll();
    send(200, [
        'ok' => true,
        'storage' => [
            'totalBytes' => $dbBytes + $uploadsBytes,
            'dbBytes' => $dbBytes,
            'uploadsBytes' => $uploadsBytes,
            'imageCount' => $imageCount,
            'videoCount' => $videoCount,
            'orphanCount' => $orphanCount,
            'orphanBytes' => $orphanBytes
        ],
        'logs' => $logs
    ]);
}

if ($route === '/api/system' && $method === 'POST') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    if (($session['role'] ?? '') !== 'superadmin') send(403, ['ok' => false, 'error' => 'هذا القسم مخصص للأدمن الرئيسي فقط']);
    $b = json_decode(file_get_contents('php://input'), true) ?? [];
    if (($b['action'] ?? '') === 'clean_orphans') {
        $active = getReferencedUploadFiles($pdo);
        $force = !empty($b['force']);
        $now = time();
        $deletedCount = 0; $freedBytes = 0;
        if (is_dir($uploadsDir)) {
            foreach (scandir($uploadsDir) ?: [] as $name) {
                if ($name === '.' || $name === '..' || isset($active[$name])) continue;
                $fp = $uploadsDir . '/' . $name;
                if (!is_file($fp)) continue;
                if (!$force && ($now - (int)filemtime($fp)) < 60) continue;
                $sz = (int)filesize($fp);
                if (@unlink($fp)) {
                    $deletedCount++;
                    $freedBytes += $sz;
                }
            }
        }
        logActivity($pdo, $session, 'storage_clean', 'تنظيف الملفات غير المستخدمة (' . $deletedCount . ' ملف)');
        send(200, ['ok' => true, 'deletedCount' => $deletedCount, 'freedBytes' => $freedBytes]);
    }
    send(400, ['ok' => false, 'error' => 'عملية غير معروفة']);
}

if ($route === '/api/backup' && $method === 'GET') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    if (($session['role'] ?? '') !== 'superadmin') send(403, ['ok' => false, 'error' => 'هذا القسم مخصص للأدمن الرئيسي فقط']);

    logActivity($pdo, $session, 'backup_download', 'تحميل نسخة احتياطية لقاعدة البيانات');
    $snapPath = $storageDir . '/backup-' . time() . '-' . bin2hex(random_bytes(2)) . '.sqlite';
    $usedSnap = false;
    try {
        $pdo->exec("VACUUM INTO '" . str_replace("'", "''", $snapPath) . "'");
        $usedSnap = is_file($snapPath);
    } catch (Throwable $e) {
        $usedSnap = false;
    }

    $sendFile = $usedSnap ? $snapPath : $dbFile;
    if (!$usedSnap) {
        try { $pdo->exec("PRAGMA wal_checkpoint(PASSIVE)"); } catch (Throwable $e) {}
    }

    $dStamp = gmdate('Y-m-d');
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="elbatoul-backup-' . $dStamp . '.sqlite"');
    header('Content-Length: ' . filesize($sendFile));
    header('Cache-Control: no-store');
    readfile($sendFile);
    if ($usedSnap && is_file($snapPath)) @unlink($snapPath);
    exit;
}

if ($route === '/api/workspace' && $method === 'GET') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    send(200, ['ok' => true, 'workspace' => getKv($pdo, 'admin_workspace') ?: null]);
}

if ($route === '/api/workspace' && $method === 'POST') {
    $session = getSessionUser($pdo);
    if (!$session) send(401, ['ok' => false, 'error' => 'غير مصرح']);
    $body = json_decode(file_get_contents('php://input'), true);
    if (!is_array($body)) send(400, ['ok' => false, 'error' => 'بيانات غير صالحة']);
    setKv($pdo, 'admin_workspace', $body);
    send(200, ['ok' => true]);
}

send(404, ['ok' => false, 'error' => 'Unknown route']);
