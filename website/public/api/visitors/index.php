<?php

declare(strict_types=1);

require __DIR__ . '/_counter.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    header('Allow: GET');
    kaz_send_json(405, ['error' => 'Method not allowed']);
}

$counterPath = kaz_counter_file_path();

try {
    if (!is_file($counterPath)) {
        kaz_send_json(200, kaz_default_counter());
    }

    $handle = fopen($counterPath, 'rb');
    if ($handle === false) {
        throw new RuntimeException('Unable to open counter file');
    }

    if (!flock($handle, LOCK_SH)) {
        throw new RuntimeException('Unable to lock counter file');
    }

    $needsWrite = false;
    $counter = kaz_read_counter_from_handle($handle, $needsWrite);

    flock($handle, LOCK_UN);
    fclose($handle);

    kaz_send_json(200, $counter);
} catch (Throwable $err) {
    if (isset($handle) && is_resource($handle)) {
        flock($handle, LOCK_UN);
        fclose($handle);
    }
    kaz_send_json(500, ['error' => 'Unable to read counter file']);
}
