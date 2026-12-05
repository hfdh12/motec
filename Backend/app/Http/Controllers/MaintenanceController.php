<?php

namespace App\Http\Controllers;

use App\Models\MaintenanceRecord;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MaintenanceController extends Controller
{
    public function getRecords(int $vehicle_id): JsonResponse
    {
        $records = MaintenanceRecord::where('vehicle_id', $vehicle_id)
            ->orderBy('service_date', 'desc')
            ->get();

        return response()->json($records);
    }

    public function store(Request $request, int $vehicle_id): JsonResponse
    {
        $validated = $request->validate([
            'service_type' => 'required|string|max:100',
            'service_date' => 'required|date',
            'odometer_km' => 'required|numeric',
            'cost_idr' => 'nullable|integer',
            'workshop_name' => 'nullable|string|max:120',
            'notes' => 'nullable|string',
        ]);

        $record = MaintenanceRecord::create([
            'vehicle_id' => $vehicle_id,
            'service_type' => $validated['service_type'],
            'service_date' => $validated['service_date'],
            'odometer_km' => (float) $validated['odometer_km'],
            'cost_idr' => (int) ($validated['cost_idr'] ?? 0),
            'workshop_name' => $validated['workshop_name'] ?? null,
            'notes' => $validated['notes'] ?? null,
        ]);

        return response()->json([
            'status' => 'success',
            'id' => $record->id,
            'record' => $record,
        ]);
    }
}
