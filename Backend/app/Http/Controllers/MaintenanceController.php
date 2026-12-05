<?php

namespace App\Http\Controllers;

use App\Models\MaintenanceRecord;
use App\Models\OdometerLog;
use App\Models\Vehicle;
use App\Models\VehicleSparepart;
use App\Services\SparepartTrackerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MaintenanceController extends Controller
{
    public function getRecords(int $vehicle_id): JsonResponse
    {
        $records = MaintenanceRecord::with('items.sparepart')
            ->where('vehicle_id', $vehicle_id)
            ->orderBy('service_date', 'desc')
            ->orderBy('id', 'desc')
            ->get()
            ->map(function (MaintenanceRecord $record) {
                $arr = $record->toArray();
                $arr['sparepart_items'] = $record->items->map(function ($item) {
                    return [
                        'id' => $item->id,
                        'vehicle_sparepart_id' => $item->vehicle_sparepart_id,
                        'part_code' => $item->sparepart?->part_code,
                        'part_name' => $item->sparepart?->part_name,
                        'category' => $item->sparepart?->category,
                        'action_type' => $item->action_type,
                        'odometer_km' => $item->odometer_km,
                    ];
                })->values()->all();
                return $arr;
            });

        return response()->json($records);
    }

    public function store(
        Request $request,
        int $vehicle_id,
        SparepartTrackerService $tracker
    ): JsonResponse {
        $vehicle = Vehicle::findOrFail($vehicle_id);

        $validated = $request->validate([
            'service_type' => 'required_without:sparepart_ids|nullable|string|max:255',
            'sparepart_ids' => 'nullable|array',
            'sparepart_ids.*' => 'integer',
            'action_type' => 'nullable|in:replaced,cleaned,inspected',
            'service_date' => 'required|date',
            'odometer_km' => 'required|numeric|min:0',
            'cost_idr' => 'nullable|integer|min:0',
            'workshop_name' => 'nullable|string|max:120',
            'notes' => 'nullable|string',
        ]);

        $tracker->ensureDefaultsForVehicle($vehicle);

        $sparepartIds = $validated['sparepart_ids'] ?? [];
        $serviceType = trim((string) ($validated['service_type'] ?? ''));

        if ($serviceType === '' && !empty($sparepartIds)) {
            $names = VehicleSparepart::where('vehicle_id', $vehicle->id)
                ->whereIn('id', $sparepartIds)
                ->pluck('part_name')
                ->all();
            $serviceType = !empty($names)
                ? 'Servis: ' . implode(', ', array_slice($names, 0, 4)) . (count($names) > 4 ? sprintf(' (+%d part)', count($names) - 4) : '')
                : 'Servis Berkala';
        }

        if ($serviceType === '') {
            return response()->json([
                'status' => 'error',
                'message' => 'Jenis pekerjaan servis atau minimal 1 sparepart wajib dipilih.',
            ], 422);
        }

        $serviceOdo = round((float) $validated['odometer_km'], 1);
        $actionType = $validated['action_type'] ?? 'replaced';

        [$record, $updatedNames] = DB::transaction(function () use (
            $vehicle,
            $validated,
            $serviceType,
            $serviceOdo,
            $sparepartIds,
            $actionType,
            $tracker
        ) {
            $record = MaintenanceRecord::create([
                'vehicle_id' => $vehicle->id,
                'service_type' => mb_substr($serviceType, 0, 100),
                'service_date' => $validated['service_date'],
                'odometer_km' => $serviceOdo,
                'cost_idr' => (int) ($validated['cost_idr'] ?? 0),
                'workshop_name' => $validated['workshop_name'] ?? null,
                'notes' => $validated['notes'] ?? null,
            ]);

            $updatedNames = $tracker->applyServiceToSpareparts(
                $vehicle,
                $record,
                $sparepartIds,
                $actionType
            );

            if ($serviceOdo > (float) ($vehicle->current_odometer_km ?? 0.0)) {
                $tracker->recordOdometer(
                    $vehicle,
                    $serviceOdo,
                    'service_record',
                    'Otomatis diperbarui dari catatan servis: ' . $record->service_type
                );
            }

            return [$record, $updatedNames];
        });

        $record->load('items.sparepart');

        return response()->json([
            'status' => 'success',
            'id' => $record->id,
            'record' => $record,
            'updated_spareparts' => $updatedNames,
            'sparepart_overview' => $tracker->getSparepartOverview($vehicle->fresh()),
        ]);
    }

    /**
     * Tampilkan daftar seluruh sparepart beserta perhitungan KM After Service.
     */
    public function getSpareparts(
        Request $request,
        int $vehicle_id,
        SparepartTrackerService $tracker
    ): JsonResponse {
        $vehicle = Vehicle::findOrFail($vehicle_id);
        $includeInactive = $request->boolean('include_inactive', false);

        return response()->json($tracker->getSparepartOverview($vehicle, $includeInactive));
    }

    /**
     * Tambah item sparepart kustom pada kendaraan.
     */
    public function storeSparepart(
        Request $request,
        int $vehicle_id,
        SparepartTrackerService $tracker
    ): JsonResponse {
        $vehicle = Vehicle::findOrFail($vehicle_id);
        $tracker->ensureDefaultsForVehicle($vehicle);

        $validated = $request->validate([
            'part_name' => 'required|string|max:120',
            'category' => 'nullable|string|max:60',
            'interval_km' => 'required|integer|min:100|max:200000',
            'interval_months' => 'nullable|integer|min:1|max:120',
            'warning_threshold_km' => 'nullable|integer|min:50|max:50000',
            'last_service_odo_km' => 'nullable|numeric|min:0',
            'last_service_date' => 'nullable|date',
        ]);

        $partCode = $tracker->makeCustomPartCode($vehicle, $validated['part_name']);
        $intervalKm = (int) $validated['interval_km'];
        $threshold = (int) ($validated['warning_threshold_km'] ?? max(100, (int) round($intervalKm * 0.1)));

        $part = VehicleSparepart::create([
            'vehicle_id' => $vehicle->id,
            'part_code' => $partCode,
            'part_name' => trim($validated['part_name']),
            'category' => trim((string) ($validated['category'] ?? 'Komponen Kustom')),
            'interval_km' => $intervalKm,
            'interval_months' => $validated['interval_months'] ?? null,
            'warning_threshold_km' => $threshold,
            'last_service_odo_km' => array_key_exists('last_service_odo_km', $validated) && $validated['last_service_odo_km'] !== null
                ? round((float) $validated['last_service_odo_km'], 1)
                : null,
            'last_service_date' => $validated['last_service_date'] ?? null,
            'is_active' => true,
            'is_custom' => true,
        ]);

        return response()->json([
            'status' => 'success',
            'sparepart' => $tracker->formatSparepartStatus($part, (float) ($vehicle->current_odometer_km ?? 0.0)),
            'overview' => $tracker->getSparepartOverview($vehicle),
        ]);
    }

    /**
     * Perbarui interval servis atau baseline odometer servis terakhir pada sparepart tertentu.
     */
    public function updateSparepart(
        Request $request,
        int $vehicle_id,
        int $part_id,
        SparepartTrackerService $tracker
    ): JsonResponse {
        $vehicle = Vehicle::findOrFail($vehicle_id);
        $part = VehicleSparepart::where('vehicle_id', $vehicle->id)
            ->where('id', $part_id)
            ->firstOrFail();

        $validated = $request->validate([
            'part_name' => 'sometimes|string|max:120',
            'category' => 'sometimes|string|max:60',
            'interval_km' => 'sometimes|integer|min:100|max:200000',
            'interval_months' => 'nullable|integer|min:1|max:120',
            'warning_threshold_km' => 'sometimes|integer|min:50|max:50000',
            'last_service_odo_km' => 'nullable|numeric|min:0',
            'last_service_date' => 'nullable|date',
            'is_active' => 'sometimes|boolean',
        ]);

        $updates = [];
        foreach (['part_name', 'category', 'interval_km', 'interval_months', 'warning_threshold_km', 'last_service_date', 'is_active'] as $field) {
            if (array_key_exists($field, $validated)) {
                $updates[$field] = $validated[$field];
            }
        }
        if (array_key_exists('last_service_odo_km', $validated)) {
            $updates['last_service_odo_km'] = $validated['last_service_odo_km'] !== null
                ? round((float) $validated['last_service_odo_km'], 1)
                : null;
        }

        $part->update($updates);
        $part->refresh();

        return response()->json([
            'status' => 'success',
            'sparepart' => $tracker->formatSparepartStatus($part, (float) ($vehicle->current_odometer_km ?? 0.0)),
            'overview' => $tracker->getSparepartOverview($vehicle),
        ]);
    }

    /**
     * Hapus sparepart kustom atau nonaktifkan sparepart bawaan.
     */
    public function destroySparepart(
        int $vehicle_id,
        int $part_id,
        SparepartTrackerService $tracker
    ): JsonResponse {
        $vehicle = Vehicle::findOrFail($vehicle_id);
        $part = VehicleSparepart::where('vehicle_id', $vehicle->id)
            ->where('id', $part_id)
            ->firstOrFail();

        if ($part->is_custom) {
            $part->delete();
            $action = 'deleted';
        } else {
            $part->update(['is_active' => false]);
            $action = 'deactivated';
        }

        return response()->json([
            'status' => 'success',
            'action' => $action,
            'overview' => $tracker->getSparepartOverview($vehicle),
        ]);
    }

    /**
     * Rekam odometer motor terkini dan hitung ulang status KM After Service semua sparepart.
     */
    public function recordOdometer(
        Request $request,
        int $vehicle_id,
        SparepartTrackerService $tracker
    ): JsonResponse {
        $vehicle = Vehicle::findOrFail($vehicle_id);

        $validated = $request->validate([
            'odometer_km' => 'required|numeric|min:0',
            'source' => 'nullable|string|max:30',
            'notes' => 'nullable|string|max:255',
            'force_override' => 'nullable|boolean',
        ]);

        try {
            $result = $tracker->recordOdometer(
                $vehicle,
                (float) $validated['odometer_km'],
                $validated['source'] ?? 'manual',
                $validated['notes'] ?? null,
                (bool) ($validated['force_override'] ?? false),
                true
            );
        } catch (\InvalidArgumentException $e) {
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
                'detail' => $e->getMessage(),
            ], 422);
        }

        return response()->json([
            'status' => 'success',
            'previous_odometer_km' => $result['previous_odometer_km'],
            'current_odometer_km' => $result['current_odometer_km'],
            'delta_km' => $result['delta_km'],
            'log' => $result['log'],
            'sparepart_overview' => $tracker->getSparepartOverview($result['vehicle']),
        ]);
    }

    /**
     * Ambil riwayat perekaman odometer sepeda motor.
     */
    public function odometerHistory(Request $request, int $vehicle_id): JsonResponse
    {
        Vehicle::findOrFail($vehicle_id);
        $limit = min(max(1, (int) $request->query('limit', 25)), 100);

        $logs = OdometerLog::where('vehicle_id', $vehicle_id)
            ->orderBy('recorded_at', 'desc')
            ->orderBy('id', 'desc')
            ->limit($limit)
            ->get();

        return response()->json($logs);
    }
}
