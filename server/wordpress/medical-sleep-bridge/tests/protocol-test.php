<?php
require_once dirname(__DIR__) . '/includes/class-mscc-protocol.php';
$passed = 0;
function check($condition, $message) { global $passed; if (!$condition) { throw new RuntimeException($message); } $passed++; }
function rejects($operation, $message) { try { $operation(); } catch (InvalidArgumentException $expected) { check(true, $message); return; } throw new RuntimeException($message); }

// RFC 7636 Appendix B vector, independently specified by the standard.
check(MSCC_Protocol::proof_valid('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'), 'RFC PKCE vector');
check(!MSCC_Protocol::proof_valid('wrong', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'), 'Reject short verifier');
check(!MSCC_Protocol::proof_valid(array(), 'challenge'), 'Reject non-string verifier');
$auth = array('client_id' => MSCC_Protocol::CLIENT, 'redirect_uri' => MSCC_Protocol::REDIRECT, 'code_challenge_method' => 'S256', 'code_challenge' => 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', 'state' => str_repeat('a', 32));
check(MSCC_Protocol::authorization_valid($auth), 'Valid fixed client');
foreach (array('https://trend50750.github.io.evil.test/', 'https://trend50750.github.io/another-repo/', MSCC_Protocol::REDIRECT . '?next=evil', MSCC_Protocol::REDIRECT . '#evil') as $redirect) {
    $bad = $auth; $bad['redirect_uri'] = $redirect;
    check(!MSCC_Protocol::authorization_valid($bad), 'Reject non-exact redirect');
}
$bad = $auth; $bad['code_challenge_method'] = 'plain'; check(!MSCC_Protocol::authorization_valid($bad), 'Reject PKCE downgrade');
$bad = $auth; $bad['state'] = 'short'; check(!MSCC_Protocol::authorization_valid($bad), 'Reject short state');
$bad = $auth; $bad['client_id'] = 'other'; check(!MSCC_Protocol::authorization_valid($bad), 'Reject other client');
check(MSCC_Protocol::origin_allowed('https://trend50750.github.io'), 'Exact origin');
$csp = MSCC_Protocol::authorization_csp();
check(strpos($csp, "form-action 'self' https://trend50750.github.io;") !== false, 'CSP permits only self and fixed callback origin after POST redirect');
check(strpos($csp, '*') === false, 'CSP contains no wildcard');
check(strpos($csp, "default-src 'none'") !== false && strpos($csp, "frame-ancestors 'none'") !== false && strpos($csp, "base-uri 'none'") !== false, 'Other restrictive authorization directives retained');
foreach (array('null', '', 'http://trend50750.github.io', 'https://trend50750.github.io.evil.test', 'https://trend50750.github.io/') as $origin) { check(!MSCC_Protocol::origin_allowed($origin), 'Reject untrusted origin'); }
$secret = MSCC_Protocol::opaque_secret();
check(strlen($secret) === 43, '256-bit token encoded length');
check(MSCC_Protocol::bearer('Bearer ' . $secret) === $secret, 'Header token');
foreach (array($secret, 'Basic ' . $secret, 'Bearer ' . $secret . ' ', 'Bearer a', 'Bearer ' . $secret . "\r\n") as $header) { check(MSCC_Protocol::bearer($header) === null, 'Strict header'); }
$zone = new DateTimeZone('Asia/Riyadh');
$range = MSCC_Protocol::range('2026-12-01', '2026-12-01', $zone);
check($range['end'] - $range['start'] + 1 === 86400, 'Inclusive local day');
check(gmdate('c', $range['start']) === '2026-11-30T21:00:00+00:00', 'Store-local timezone conversion');
$dst = MSCC_Protocol::range('2026-03-29', '2026-03-29', new DateTimeZone('Europe/London'));
check($dst['end'] - $dst['start'] + 1 === 23 * 3600, 'DST day has 23 hours');
check(MSCC_Protocol::range('2026-01-01', '2026-03-31', $zone)['to'] === '2026-03-31', '90-day maximum accepted');
foreach (array(array('2026-02-30', '2026-03-01'), array('2026-12-02', '2026-12-01'), array('2026-01-01', '2026-04-01'), array('2026-1-01', '2026-01-01'), array(null, '2026-01-01')) as $dates) {
    rejects(function() use ($dates, $zone) { MSCC_Protocol::range($dates[0], $dates[1], $zone); }, 'Invalid range rejected');
}
check(MSCC_Protocol::page('25', 1, 25) === 25, 'Page boundary accepted');
foreach (array('26', '0', '-1', '1.0', '1e2', array(), '1 OR 1=1') as $page) { rejects(function() use ($page) { MSCC_Protocol::page($page, 1, 25); }, 'Invalid pagination rejected'); }
check(MSCC_Protocol::decimal(MSCC_Protocol::minor_units('0.10', 2) + MSCC_Protocol::minor_units('0.20', 2), 2) === '0.30', 'Exact minor-unit addition');
check(MSCC_Protocol::decimal(MSCC_Protocol::minor_units('115.00', 2) - MSCC_Protocol::minor_units('10.25', 2), 2) === '104.75', 'Exact refund subtraction');
check(MSCC_Protocol::decimal(-125, 2) === '-1.25', 'Negative monetary formatting');
check(MSCC_Protocol::minor_units('1.005', 2) === 101, 'Defined decimal rounding');
check(MSCC_Protocol::minor_units('12', 0) === 12, 'Zero-decimal currency');
rejects(function() { MSCC_Protocol::minor_units('NaN', 2); }, 'Reject invalid monetary amount');
echo "PASS: $passed protocol/security/date/money assertions\n";
