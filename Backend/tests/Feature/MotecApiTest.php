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
            ->assertJsonPath('engine_rpm', 4500)
            ->assertJsonPath('oil_health_percent', 100)
            ->assertJsonPath('fuel_level_percent', 100)
            ->assertJsonStructure(['timestamp']);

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

        // 6. ELM327 decode (including SEARCHING... prefix resilience, 01A6 odometer & 015C/0146/0142)
        $this->postJson('/api/elm327/decode', [
            'responses' => [
                '0142' => '41 42 36 B0',
                '010C' => '41 0C 1A F8',
                '010B' => '41 0B 65',
                '015C' => '41 5C 7B',
                '0146' => '41 46 46',
                '0114' => '41 14 5A',
                '012F' => "SEARCHING...\r41 2F CC",
                '01A6' => '41 A6 00 01 E2 40',
                '03' => '43 01 15 00 00',
            ],
        ])->assertStatus(200)
            ->assertJsonPath('decoded.battery_voltage_v', 14)
            ->assertJsonPath('decoded.map_sensor_kpa', 101)
            ->assertJsonPath('decoded.engine_temp_c', 83)
            ->assertJsonPath('decoded.ambient_temp_c', 30)
            ->assertJsonPath('decoded.o2_sensor_v', 0.45)
            ->assertJsonPath('decoded.fuel_level_percent', 80)
            ->assertJsonPath('decoded.odometer_km', 12345.6)
            ->assertJsonPath('decoded.dtc_codes.0', 'P0115');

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
