<?php

namespace Tests\Feature;

use App\Models\DtcLibrary;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class MotecApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_core_motec_rest_api_endpoints_and_cors(): void
    {
        User::create([
            'full_name' => 'Test Rider',
            'name' => 'Test Rider',
            'email' => 'rider@motec.id',
            'password_hash' => 'hash',
            'password' => Hash::make('secret123'),
            'role' => 'owner',
        ]);

        DtcLibrary::create([
            'code' => 'P0115',
            'category' => 'Cooling / Sensor',
            'title_id' => 'Gangguan Sensor ECT',
            'title_en' => 'ECT Circuit Malfunction',
            'severity' => 'critical',
            'description_id' => 'Sensor suhu mesin error',
            'recommendation_id' => 'Cek kabel sensor ECT',
        ]);

        // 1. Create vehicle & check CORS header
        $createRes = $this->withHeaders(['Origin' => 'http://localhost:5173'])
            ->postJson('/api/vehicles', [
                'brand' => 'Yamaha',
                'model' => 'NMAX 155',
                'plate_number' => 'B 1234 MOT',
                'year' => 2024,
                'engine_displacement_cc' => 155,
                'cooling_type' => 'liquid',
            ]);

        $createRes->assertStatus(200)
            ->assertHeader('Access-Control-Allow-Origin', '*')
            ->assertJsonPath('status', 'success');

        $vehicleId = $createRes->json('id');

        // 2. List & show vehicles
        $this->getJson('/api/vehicles')->assertStatus(200)->assertJsonCount(1);
        $this->getJson("/api/vehicles/{$vehicleId}")
            ->assertStatus(200)
            ->assertJsonPath('vehicle.plate_number', 'B 1234 MOT');

        // 3. Telemetry ingest & latest
        $this->postJson('/api/telemetry/ingest', [
            'vehicle_id' => $vehicleId,
            'engine_rpm' => 4500,
            'speed_kmh' => 60,
            'engine_temp_c' => 86,
            'battery_voltage_v' => 14.1,
        ])->assertStatus(200)->assertJsonPath('status', 'success');

        $this->getJson("/api/telemetry/{$vehicleId}/latest")
            ->assertStatus(200)
            ->assertJsonPath('engine_rpm', 4500);

        // 4. Diagnostics scan
        $this->postJson("/api/diagnostics/run-scan/{$vehicleId}")
            ->assertStatus(200)
            ->assertJsonPath('vehicle.id', $vehicleId);

        // 5. DTC library, inject, clear
        $this->getJson('/api/dtc/library')->assertStatus(200)->assertJsonCount(1);
        $this->postJson("/api/dtc/inject/{$vehicleId}?dtc_code=P0115")
            ->assertStatus(200)
            ->assertJsonPath('status', 'success');
        $this->postJson("/api/dtc/clear/{$vehicleId}")
            ->assertStatus(200)
            ->assertJsonPath('status', 'success');

        // 6. ELM327 decode
        $this->postJson('/api/elm327/decode', [
            'responses' => ['010C' => '41 0C 1A F8', '03' => '43 01 15 00 00'],
        ])->assertStatus(200)->assertJsonPath('decoded.dtc_codes.0', 'P0115');

        // 7. Maintenance create & list
        $this->postJson("/api/maintenance/{$vehicleId}", [
            'service_type' => 'Ganti Oli Mesin',
            'service_date' => '2026-12-05',
            'odometer_km' => 1500,
            'cost_idr' => 85000,
            'workshop_name' => 'Bengkel MOTEC',
        ])->assertStatus(200)->assertJsonPath('status', 'success');

        $this->getJson("/api/maintenance/{$vehicleId}")
            ->assertStatus(200)
            ->assertJsonCount(1);
    }
}
