<?php

use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Web Entry Routes - MOTEC REST API
|--------------------------------------------------------------------------
*/

Route::get('/', function () {
    return response()->json([
        'service' => 'MOTEC REST API',
        'description' => 'Motor Technical Check & IoT OBD-II Telemetry API',
        'status' => 'running',
        'health_endpoint' => url('/up'),
        'api_prefix' => url('/api'),
    ]);
});
