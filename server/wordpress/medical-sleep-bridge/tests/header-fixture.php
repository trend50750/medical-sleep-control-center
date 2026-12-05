<?php
/** Local PHP development-server fixture: no WordPress/store access, not for deployment. */
if (PHP_SAPI !== 'cli-server') { http_response_code(403); exit; }
define('ABSPATH', __DIR__ . '/');
function add_action(...$args) {} function add_filter(...$args) {}
function register_activation_hook(...$args) {} function register_deactivation_hook(...$args) {}
function nocache_headers() { header('Cache-Control: no-cache'); }
require_once dirname(__DIR__) . '/medical-sleep-bridge.php';
$method = new ReflectionMethod('MSCC_Bridge', 'authorization_headers');
$method->setAccessible(true);
$method->invoke(null);
header('Content-Type: application/json');
echo '{"fixture":"authorization-headers"}';
