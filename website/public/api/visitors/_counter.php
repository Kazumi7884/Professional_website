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

function kaz_sanitize_counter(array $data): array
{
    $count = isset($data['count']) ? (int) $data['count'] : 0;
    if ($count < 0) {
        $count = 0;
    }

    $updatedAt = kaz_is_valid_timestamp($data['updatedAt'] ?? null)
        ? (string) $data['updatedAt']
        : gmdate('c');

    return [
        'count' => $count,
        'updatedAt' => $updatedAt,
    ];
}

function kaz_read_counter_from_handle($handle, bool &$needsWrite = false): array
{
    rewind($handle);
    $raw = stream_get_contents($handle);
    if (!is_string($raw) || trim($raw) === '') {
        $needsWrite = true;
        return kaz_default_counter();
    }

    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        $needsWrite = true;
        return kaz_default_counter();
    }

    $sanitized = kaz_sanitize_counter($decoded);
    if ($sanitized !== $decoded) {
        $needsWrite = true;
    }

    return $sanitized;
}

function kaz_write_counter_to_handle($handle, array $counter): void
{
    $payload = json_encode(
        kaz_sanitize_counter($counter),
        JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES
    );
    if (!is_string($payload)) {
        throw new RuntimeException('Failed to encode visitor counter payload.');
    }

    rewind($handle);
    if (!ftruncate($handle, 0)) {
        throw new RuntimeException('Failed to truncate counter file.');
    }
    if (fwrite($handle, $payload . PHP_EOL) === false) {
        throw new RuntimeException('Failed to write counter file.');
    }
    fflush($handle);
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
