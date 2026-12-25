<?php

declare(strict_types=1);

require dirname(__DIR__) . '/_counter.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    kaz_send_json(405, ['error' => 'Method not allowed']);
}

try {
    $handle = kaz_lock_counter(LOCK_EX);
    $counter = kaz_read_counter();
    if ($counter['count'] === PHP_INT_MAX) {
        throw new RuntimeException('Counter capacity exhausted.');
    }
    $counter['count']++;
    $counter['updatedAt'] = gmdate('c');
    kaz_write_counter($counter);
    kaz_unlock_counter($handle);
    kaz_send_json(200, $counter);
} catch (Throwable $err) {
    if (isset($handle) && is_resource($handle)) {
        kaz_unlock_counter($handle);
    }
    kaz_send_json(500, ['error' => 'Unable to update counter file']);
}
