<?php

declare(strict_types=1);

require __DIR__ . '/_counter.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    header('Allow: GET');
    kaz_send_json(405, ['error' => 'Method not allowed']);
}

try {
    $handle = kaz_lock_counter(LOCK_SH);
    $counter = kaz_read_counter();
    kaz_unlock_counter($handle);
    kaz_send_json(200, $counter);
} catch (Throwable $err) {
    if (isset($handle) && is_resource($handle)) {
        kaz_unlock_counter($handle);
    }
    kaz_send_json(500, ['error' => 'Unable to read counter file']);
}
