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

    public function test_odometer_recording_and_all_spareparts_after_service_tracking(): void
    {
        User::create([
            'full_name' => 'Service Rider',
            'name' => 'Service Rider',
            'email' => 'service@motec.id',
            'password_hash' => 'hash',
            'password' => Hash::make('secret123'),
            'role' => 'owner',
        ]);

        // 1. Create matic vehicle with starting odometer 1000 km
        $vRes = $this->postJson('/api/vehicles', [
            'brand' => 'Honda',
            'model' => 'BeAT Deluxe eSP',
            'plate_number' => 'B 9090 ODO',
            'year' => 2024,
            'engine_displacement_cc' => 110,
            'cooling_type' => 'air',
            'transmission_type' => 'matic',
            'current_odometer_km' => 1000,
        ])->assertStatus(200);

        $vehicleId = $vRes->json('id');

        // 2. Fetch auto-generated spareparts and verify air-cooled matic preset
        $overview = $this->getJson("/api/maintenance/{$vehicleId}/spareparts")
            ->assertStatus(200)
            ->assertJsonPath('current_odometer_km', 1000)
            ->json();

        $parts = collect($overview['spareparts']);
        $engineOil = $parts->firstWhere('part_code', 'engine_oil');
        $vBelt = $parts->firstWhere('part_code', 'v_belt');
        $coolant = $parts->firstWhere('part_code', 'coolant');

        $this->assertNotNull($engineOil);
        $this->assertNotNull($vBelt);
        $this->assertNull($coolant); // Air-cooled bike should not include radiator coolant by default
        $this->assertEquals('untracked', $engineOil['status']);

        // 3. Set baseline for engine oil & v-belt at 1000 km
        $this->putJson("/api/maintenance/{$vehicleId}/spareparts/{$engineOil['id']}", [
            'last_service_odo_km' => 1000,
        ])->assertStatus(200)
            ->assertJsonPath('sparepart.km_after_service', 0)
            ->assertJsonPath('sparepart.status', 'good');

        $this->putJson("/api/maintenance/{$vehicleId}/spareparts/{$vBelt['id']}", [
            'last_service_odo_km' => 1000,
        ])->assertStatus(200);

        // 4. Record odometer at 2800 km -> engine_oil (interval 2000, warn 300) should be due_soon
        $this->postJson("/api/vehicles/{$vehicleId}/odometer", [
            'odometer_km' => 2800,
            'source' => 'manual',
            'notes' => 'Cek sebelum touring',
        ])->assertStatus(200)
            ->assertJsonPath('current_odometer_km', 2800)
            ->assertJsonPath('delta_km', 1800)
            ->assertJsonPath('sparepart_overview.summary.due_soon_count', 1);

        // 5. Lower odometer without force_override must fail cleanly with 422
        $this->postJson("/api/vehicles/{$vehicleId}/odometer", [
            'odometer_km' => 2500,
        ])->assertStatus(422);

        // 6. Record odometer at 3200 km -> engine_oil becomes overdue (+200 km)
        $this->postJson("/api/vehicles/{$vehicleId}/odometer", [
            'odometer_km' => 3200,
            'source' => 'obd_trip',
        ])->assertStatus(200)
            ->assertJsonPath('sparepart_overview.summary.overdue_count', 1);

        $this->getJson("/api/vehicles/{$vehicleId}")
            ->assertStatus(200)
            ->assertJsonPath('sparepart_summary.overdue_count', 1);

        // 7. Record multi-part service for engine_oil at 3200 km -> resets engine_oil to 0 km while v_belt stays at 2200 km
        $svcRes = $this->postJson("/api/maintenance/{$vehicleId}", [
            'sparepart_ids' => [$engineOil['id']],
            'action_type' => 'replaced',
            'service_date' => '2026-12-05',
            'odometer_km' => 3200,
            'cost_idr' => 75000,
            'workshop_name' => 'AHASS MOTEC',
        ])->assertStatus(200)
            ->assertJsonPath('sparepart_overview.summary.overdue_count', 0);

        $updatedOil = collect($svcRes->json('sparepart_overview.spareparts'))->firstWhere('id', $engineOil['id']);
        $updatedVBelt = collect($svcRes->json('sparepart_overview.spareparts'))->firstWhere('id', $vBelt['id']);

        $this->assertEquals(0, $updatedOil['km_after_service']);
        $this->assertEquals('good', $updatedOil['status']);
        $this->assertEquals(2200, $updatedVBelt['km_after_service']);

        // 8. Custom sparepart create & delete, plus odometer history log count
        $customRes = $this->postJson("/api/maintenance/{$vehicleId}/spareparts", [
            'part_name' => 'Bearing Roda Depan',
            'category' => 'Kaki-kaki',
            'interval_km' => 15000,
            'last_service_odo_km' => 1200,
        ])->assertStatus(200)
            ->assertJsonPath('sparepart.km_after_service', 2000);

        $customId = $customRes->json('sparepart.id');
        $this->deleteJson("/api/maintenance/{$vehicleId}/spareparts/{$customId}")
            ->assertStatus(200)
            ->assertJsonPath('action', 'deleted');

        $this->getJson("/api/vehicles/{$vehicleId}/odometer/history")
            ->assertStatus(200)
            ->assertJsonCount(3);
    }

    public function test_database_seeder_populates_vehicles_and_sparepart_lifecycles(): void
    {
        $this->seed(\Database\Seeders\DatabaseSeeder::class);

        $vehicles = $this->getJson('/api/vehicles')
            ->assertStatus(200)
            ->assertJsonCount(5)
            ->json();

        $vario = collect($vehicles)->firstWhere('plate_number', 'B 5119 JKT');
        $this->assertNotNull($vario);
        $this->assertGreaterThan(0, $vario['sparepart_summary']['overdue_count']);
    }
}
