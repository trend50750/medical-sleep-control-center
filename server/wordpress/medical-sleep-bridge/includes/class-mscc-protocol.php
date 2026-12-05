<?php
/** Pure protocol validation, deliberately independent of WordPress. */
final class MSCC_Protocol {
    const ORIGIN = 'https://trend50750.github.io';
    const REDIRECT = 'https://trend50750.github.io/medical-sleep-control-center/';
    const CLIENT = 'medical-sleep-dashboard';

    public static function authorization_csp() {
        // Chromium applies form-action to the redirect following a same-origin POST.
        // This fixed origin is also the only return destination allowed by the protocol.
        return "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' " . self::ORIGIN . "; frame-ancestors 'none'; base-uri 'none'";
    }

    public static function origin_allowed($origin) {
        return is_string($origin) && hash_equals(self::ORIGIN, $origin);
    }

    public static function authorization_valid($input) {
        return is_array($input)
            && isset($input['client_id'], $input['redirect_uri'], $input['code_challenge_method'], $input['code_challenge'], $input['state'])
            && $input['client_id'] === self::CLIENT
            && $input['redirect_uri'] === self::REDIRECT
            && $input['code_challenge_method'] === 'S256'
            && is_string($input['code_challenge']) && preg_match('/\A[A-Za-z0-9_-]{43}\z/', $input['code_challenge']) === 1
            && is_string($input['state']) && preg_match('/\A[A-Za-z0-9_-]{22,128}\z/', $input['state']) === 1;
    }

    public static function proof_valid($verifier, $challenge) {
        if (!is_string($verifier) || preg_match('/\A[A-Za-z0-9._~-]{43,128}\z/', $verifier) !== 1 || !is_string($challenge)) {
            return false;
        }
        return hash_equals($challenge, rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='));
    }

    public static function opaque_secret() {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }

    public static function bearer($header) {
        if (!is_string($header) || preg_match('/\ABearer ([A-Za-z0-9_-]{43})\z/', $header, $matches) !== 1) {
            return null;
        }
        return $matches[1];
    }

    public static function range($from, $to, DateTimeZone $timezone) {
        foreach (array($from, $to) as $value) {
            if (!is_string($value) || preg_match('/\A\d{4}-\d{2}-\d{2}\z/', $value) !== 1) {
                throw new InvalidArgumentException('Dates must use YYYY-MM-DD.');
            }
        }
        $start = DateTimeImmutable::createFromFormat('!Y-m-d', $from, $timezone);
        $end = DateTimeImmutable::createFromFormat('!Y-m-d', $to, $timezone);
        if (!$start || !$end || $start->format('Y-m-d') !== $from || $end->format('Y-m-d') !== $to || $end < $start) {
            throw new InvalidArgumentException('Invalid date range.');
        }
        if ((int) $start->diff($end)->format('%a') + 1 > 90) {
            throw new InvalidArgumentException('The selected range cannot exceed 90 days.');
        }
        return array('from' => $from, 'to' => $to, 'start' => $start->getTimestamp(), 'end' => $end->modify('+1 day')->getTimestamp() - 1, 'timezone' => $timezone->getName(), 'basis' => 'order_created');
    }

    public static function page($value, $default, $maximum) {
        if ($value === null || $value === '') {
            return $default;
        }
        if ((!is_int($value) && !is_string($value)) || preg_match('/\A[1-9]\d{0,5}\z/', (string) $value) !== 1 || (int) $value > $maximum) {
            throw new InvalidArgumentException('Invalid pagination.');
        }
        return (int) $value;
    }

    public static function minor_units($value, $places) {
        $value = (string) $value;
        if ($places < 0 || $places > 6 || preg_match('/\A(-?)(\d+)(?:\.(\d+))?\z/', $value, $parts) !== 1) {
            throw new InvalidArgumentException('Invalid monetary value.');
        }
        $fraction = isset($parts[3]) ? $parts[3] : '';
        $factor = 10 ** $places;
        if (strlen($parts[2]) > 11) { throw new InvalidArgumentException('Monetary value exceeds the supported range.'); }
        $minor = (int) $parts[2] * $factor + (int) str_pad(substr($fraction, 0, $places), $places, '0');
        if (isset($fraction[$places]) && (int) $fraction[$places] >= 5) { $minor++; }
        return $parts[1] === '-' ? -$minor : $minor;
    }

    public static function decimal($minor, $places) {
        $sign = $minor < 0 ? '-' : '';
        $absolute = abs($minor);
        $factor = 10 ** $places;
        return $sign . intdiv($absolute, $factor) . ($places ? '.' . str_pad((string) ($absolute % $factor), $places, '0', STR_PAD_LEFT) : '');
    }
}
