<?php

declare(strict_types=1);

function kaz_counter_file_path(): string
{
    return dirname(__DIR__, 2) . '/data/visitors_counter.json';
}

function kaz_prepare_counter_directory(): void
{
    $counterDir = dirname(kaz_counter_file_path());
    if (is_dir($counterDir)) {
        return;
    }
    if (!mkdir($counterDir, 0755, true) && !is_dir($counterDir)) {
        throw new RuntimeException('Unable to create counter directory.');
    }
}

function kaz_default_counter(): array
{
    return [
        'count' => 0,
        'updatedAt' => gmdate('c'),
    ];
}

function kaz_is_valid_timestamp($value): bool
{
    return is_string($value) && strtotime($value) !== false;
}

function kaz_lock_counter(int $mode)
{
    kaz_prepare_counter_directory();
    $handle = fopen(kaz_counter_file_path() . '.lock', 'c+');
    if ($handle === false) {
        throw new RuntimeException('Unable to open counter lock.');
    }
    if (!flock($handle, $mode)) {
        fclose($handle);
        throw new RuntimeException('Unable to lock counter file.');
    }
    return $handle;
}

function kaz_unlock_counter($handle): void
{
    flock($handle, LOCK_UN);
    fclose($handle);
}

// Called while holding the independent counter lock.
function kaz_read_counter(): array
{
    $path = kaz_counter_file_path();
    clearstatcache(true, $path);
    if (!file_exists($path)) {
        return kaz_default_counter();
    }
    $raw = file_get_contents($path);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;
    if (!is_array($decoded) || !isset($decoded['count']) ||
        !is_int($decoded['count']) || $decoded['count'] < 0 ||
        !kaz_is_valid_timestamp($decoded['updatedAt'] ?? null)) {
        throw new RuntimeException('Invalid counter data; preserving existing file.');
    }
    return ['count' => $decoded['count'], 'updatedAt' => $decoded['updatedAt']];
}

// The stable lock file remains in place across atomic replacement of the data file.
function kaz_write_counter(array $counter): void
{
    $path = kaz_counter_file_path();
    $payload = json_encode($counter, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    if (!is_string($payload)) {
        throw new RuntimeException('Failed to encode visitor counter payload.');
    }
    $payload .= PHP_EOL;
    $temporary = tempnam(dirname($path), 'visitors-counter-');
    if ($temporary === false) {
        throw new RuntimeException('Unable to create temporary counter file.');
    }
    $handle = null;
    try {
        // tempnam can fall back to a different filesystem; do not use that file.
        if (dirname($temporary) !== realpath(dirname($path))) {
            throw new RuntimeException('Counter temporary file escaped its directory.');
        }
        $handle = fopen($temporary, 'wb');
        if ($handle === false) {
            throw new RuntimeException('Unable to open temporary counter file.');
        }
        $offset = 0;
        $length = strlen($payload);
        while ($offset < $length) {
            $written = fwrite($handle, substr($payload, $offset));
            if ($written === false || $written === 0) {
                throw new RuntimeException('Failed to write counter file.');
            }
            $offset += $written;
        }
        if (!fflush($handle) || (function_exists('fsync') && !fsync($handle))) {
            throw new RuntimeException('Failed to flush counter file.');
        }
        fclose($handle);
        $handle = null;
        if (!rename($temporary, $path)) {
            throw new RuntimeException('Failed to replace counter file.');
        }
    } finally {
        if (is_resource($handle)) {
            fclose($handle);
        }
        if (is_file($temporary)) {
            unlink($temporary);
        }
    }
}

function kaz_send_json(int $status, array $payload): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES);
    exit;
}
