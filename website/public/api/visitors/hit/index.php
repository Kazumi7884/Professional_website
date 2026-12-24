<?php

declare(strict_types=1);

require dirname(__DIR__) . '/_counter.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    kaz_send_json(405, ['error' => 'Method not allowed']);
}

$counterPath = kaz_counter_file_path();

try {
    kaz_prepare_counter_directory();
    $handle = fopen($counterPath, 'c+');
    if ($handle === false) {
        throw new RuntimeException('Unable to open counter file');
    }

    if (!flock($handle, LOCK_EX)) {
        throw new RuntimeException('Unable to lock counter file');
    }

    $counter = kaz_read_counter_from_handle($handle);
    $counter['count'] = (int) $counter['count'] + 1;
    $counter['updatedAt'] = gmdate('c');

    kaz_write_counter_to_handle($handle, $counter);
    flock($handle, LOCK_UN);
    fclose($handle);

    kaz_send_json(200, $counter);
} catch (Throwable $err) {
    if (isset($handle) && is_resource($handle)) {
        flock($handle, LOCK_UN);
        fclose($handle);
    }
    kaz_send_json(500, ['error' => 'Unable to update counter file']);
}
