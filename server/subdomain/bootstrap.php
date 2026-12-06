<?php
// This file is deployed only in public_html/dashboard next to the existing WordPress installation.
if (!defined('MSCC_GATEWAY_ENTRY')) { http_response_code(404); exit; }
$mscc_https=(!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (isset($_SERVER['SERVER_PORT']) && (string)$_SERVER['SERVER_PORT']==='443');
if (!$mscc_https || strtolower($_SERVER['HTTP_HOST'] ?? '') !== 'dashboard.medicalsleep.com.sa') {
    header('Cache-Control: private, no-store, max-age=0'); http_response_code(403); exit('HTTPS dashboard host required.');
}
define('DONOTCACHEPAGE',true);
$mscc_wp_load=dirname(__DIR__).'/wp-load.php';
if (!is_file($mscc_wp_load) || !is_readable($mscc_wp_load)) { http_response_code(503); exit('Dashboard configuration unavailable.'); }
require_once $mscc_wp_load;
if (!class_exists('MSCC_Dashboard') || MSCC_Dashboard::VERSION !== '0.5.0') { header('Cache-Control: private, no-store, max-age=0'); http_response_code(503); exit('Dashboard bridge update required.'); }
