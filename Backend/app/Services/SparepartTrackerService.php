<?php

namespace App\Services;

use App\Models\MaintenanceRecord;
use App\Models\MaintenanceRecordItem;
use App\Models\OdometerLog;
use App\Models\Vehicle;
use App\Models\VehicleSparepart;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

class SparepartTrackerService
{
    private const MANUAL_MODEL_KEYWORDS = [
        'ninja', 'zx', 'cbr', 'cb150', 'r15', 'r25', 'mt-15', 'mt15', 'vixion',
        'gsx', 'satria', 'sonic', 'supra', 'mx', 'klx', 'crf', 'wr155', 'xsr', 'duke',
    ];

    /**
     * Katalog default seluruh sparepart sepeda motor beserta interval servis standar (km & bulan).
     */
    private const DEFAULT_CATALOG = [
        [
            'part_code' => 'engine_oil',
            'part_name' => 'Oli Mesin',
            'category' => 'Pelumasan',
            'interval_km' => 2000,
            'interval_months' => 2,
            'warning_threshold_km' => 300,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'gear_oil',
            'part_name' => 'Oli Gardan / Transmisi',
            'category' => 'Pelumasan',
            'interval_km' => 4000,
            'interval_months' => 4,
            'warning_threshold_km' => 500,
            'transmissions' => ['matic'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'oil_filter',
            'part_name' => 'Filter Oli Mesin',
            'category' => 'Pelumasan',
            'interval_km' => 4000,
            'interval_months' => 4,
            'warning_threshold_km' => 500,
            'transmissions' => ['manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'air_filter',
            'part_name' => 'Filter Udara',
            'category' => 'Pengapian & Injeksi',
            'interval_km' => 8000,
            'interval_months' => 8,
            'warning_threshold_km' => 800,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'spark_plug',
            'part_name' => 'Busi Pengapian',
            'category' => 'Pengapian & Injeksi',
            'interval_km' => 8000,
            'interval_months' => 8,
            'warning_threshold_km' => 800,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'throttle_body',
            'part_name' => 'Servis Injeksi & Throttle Body',
            'category' => 'Pengapian & Injeksi',
            'interval_km' => 8000,
            'interval_months' => 6,
            'warning_threshold_km' => 800,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'cvt_service',
            'part_name' => 'Pembersihan CVT & Grease',
            'category' => 'CVT / Transmisi',
            'interval_km' => 4000,
            'interval_months' => 4,
            'warning_threshold_km' => 500,
            'transmissions' => ['matic'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'cvt_roller',
            'part_name' => 'Roller & Kampas Ganda CVT',
            'category' => 'CVT / Transmisi',
            'interval_km' => 12000,
            'interval_months' => 12,
            'warning_threshold_km' => 1000,
            'transmissions' => ['matic'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'v_belt',
            'part_name' => 'V-Belt CVT',
            'category' => 'CVT / Transmisi',
            'interval_km' => 20000,
            'interval_months' => 20,
            'warning_threshold_km' => 2000,
            'transmissions' => ['matic'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'drive_chain',
            'part_name' => 'Rantai & Gear Set',
            'category' => 'CVT / Transmisi',
            'interval_km' => 15000,
            'interval_months' => 15,
            'warning_threshold_km' => 1500,
            'transmissions' => ['manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'clutch_plate',
            'part_name' => 'Kampas Kopling',
            'category' => 'CVT / Transmisi',
            'interval_km' => 24000,
            'interval_months' => 24,
            'warning_threshold_km' => 2000,
            'transmissions' => ['manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'brake_pad_front',
            'part_name' => 'Kampas Rem Depan',
            'category' => 'Pengereman & Kaki-kaki',
            'interval_km' => 10000,
            'interval_months' => 10,
            'warning_threshold_km' => 1000,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'brake_pad_rear',
            'part_name' => 'Kampas Rem Belakang',
            'category' => 'Pengereman & Kaki-kaki',
            'interval_km' => 12000,
            'interval_months' => 12,
            'warning_threshold_km' => 1000,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'brake_fluid',
            'part_name' => 'Minyak Rem (DOT 4)',
            'category' => 'Pengereman & Kaki-kaki',
            'interval_km' => 20000,
            'interval_months' => 24,
            'warning_threshold_km' => 2000,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'tire_front',
            'part_name' => 'Ban Depan',
            'category' => 'Pengereman & Kaki-kaki',
            'interval_km' => 15000,
            'interval_months' => 18,
            'warning_threshold_km' => 1500,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'tire_rear',
            'part_name' => 'Ban Belakang',
            'category' => 'Pengereman & Kaki-kaki',
            'interval_km' => 12000,
            'interval_months' => 15,
            'warning_threshold_km' => 1200,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
        [
            'part_code' => 'coolant',
            'part_name' => 'Air Radiator (Coolant)',
            'category' => 'Pendingin & Kelistrikan',
            'interval_km' => 12000,
            'interval_months' => 12,
            'warning_threshold_km' => 1000,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid'],
        ],
        [
            'part_code' => 'battery',
            'part_name' => 'Aki / Baterai Motor',
            'category' => 'Pendingin & Kelistrikan',
            'interval_km' => 24000,
            'interval_months' => 24,
            'warning_threshold_km' => 2000,
            'transmissions' => ['matic', 'manual'],
            'cooling' => ['liquid', 'air'],
        ],
    ];

    /**
     * Deteksi tipe transmisi ('matic' vs 'manual') dari nama model motor.
     */
    public static function inferTransmissionType(string $model): string
    {
        $lower = strtolower($model);
        foreach (self::MANUAL_MODEL_KEYWORDS as $keyword) {
            if (str_contains($lower, $keyword)) {
                return 'manual';
            }
        }

        return 'matic';
    }

    /**
     * Pastikan daftar sparepart bawaan sudah dibuat untuk kendaraan terkait.
     */
    public function ensureDefaultsForVehicle(
        Vehicle $vehicle,
        ?float $initialBaselineOdo = null,
        ?string $initialServiceDate = null
    ): void {
        if ($vehicle->spareparts()->exists()) {
            return;
        }

        $transmission = $vehicle->transmission_type ?: self::inferTransmissionType($vehicle->model ?? '');
        $cooling = $vehicle->cooling_type ?: 'liquid';

        foreach (self::DEFAULT_CATALOG as $item) {
            if (!in_array($transmission, $item['transmissions'], true)) {
                continue;
            }
            if (!in_array($cooling, $item['cooling'], true)) {
                continue;
            }

            VehicleSparepart::create([
                'vehicle_id' => $vehicle->id,
                'part_code' => $item['part_code'],
                'part_name' => $item['part_name'],
                'category' => $item['category'],
                'interval_km' => $item['interval_km'],
                'interval_months' => $item['interval_months'],
                'warning_threshold_km' => $item['warning_threshold_km'],
                'last_service_odo_km' => $initialBaselineOdo,
                'last_service_date' => $initialServiceDate,
                'is_active' => true,
                'is_custom' => false,
            ]);
        }
    }

    /**
     * Rekam odometer terbaru, perbarui profil kendaraan & cache telemetri, serta catat ke odometer_logs.
     */
    public function recordOdometer(
        Vehicle $vehicle,
        float $odometerKm,
        string $source = 'manual',
        ?string $notes = null,
        bool $forceOverride = false,
        bool $createLog = true
    ): array {
        if ($odometerKm < 0) {
            throw new \InvalidArgumentException('Angka odometer tidak boleh bernilai negatif.');
        }

        $roundedOdo = round($odometerKm, 1);
        $prevOdo = round((float) ($vehicle->current_odometer_km ?? 0.0), 1);

        if (!$forceOverride && $roundedOdo < $prevOdo) {
            throw new \InvalidArgumentException(
                sprintf(
                    'Odometer baru (%.1f km) lebih kecil dari odometer tercatat saat ini (%.1f km). Aktifkan opsi koreksi jika memang ingin menurunkan angka.',
                    $roundedOdo,
                    $prevOdo
                )
            );
        }

        $deltaKm = round($roundedOdo - $prevOdo, 1);
        $now = now();

        $vehicle->update([
            'current_odometer_km' => $roundedOdo,
            'last_ping_at' => $now,
        ]);

        $cached = Cache::get("telemetry_latest_{$vehicle->id}");
        if (is_array($cached)) {
            $cached['odometer_km'] = $roundedOdo;
            Cache::put("telemetry_latest_{$vehicle->id}", $cached, 300);
        }

        $log = null;
        if ($createLog) {
            $log = OdometerLog::create([
                'vehicle_id' => $vehicle->id,
                'odometer_km' => $roundedOdo,
                'delta_km' => $deltaKm,
                'source' => $source,
                'recorded_at' => $now,
                'notes' => $notes,
            ]);
        }

        return [
            'vehicle' => $vehicle->fresh(),
            'log' => $log,
            'previous_odometer_km' => $prevOdo,
            'current_odometer_km' => $roundedOdo,
            'delta_km' => $deltaKm,
        ];
    }

    /**
     * Terapkan catatan servis pada daftar sparepart terpilih agar KM After Service ter-reset bersih.
     */
    public function applyServiceToSpareparts(
        Vehicle $vehicle,
        MaintenanceRecord $record,
        array $sparepartIds,
        string $actionType = 'replaced'
    ): array {
        $this->ensureDefaultsForVehicle($vehicle);

        $ids = array_values(array_unique(array_filter(array_map('intval', $sparepartIds))));
        if (empty($ids)) {
            return [];
        }

        $parts = VehicleSparepart::where('vehicle_id', $vehicle->id)
            ->whereIn('id', $ids)
            ->get();

        $recordOdo = round((float) $record->odometer_km, 1);
        $recordDate = $record->service_date instanceof Carbon
            ? $record->service_date->toDateString()
            : (string) $record->service_date;

        $updatedNames = [];
        foreach ($parts as $part) {
            MaintenanceRecordItem::updateOrCreate(
                [
                    'maintenance_record_id' => $record->id,
                    'vehicle_sparepart_id' => $part->id,
                ],
                [
                    'action_type' => $actionType,
                    'odometer_km' => $recordOdo,
                ]
            );

            $shouldUpdateLatest = $part->last_service_odo_km === null
                || $recordOdo >= (float) $part->last_service_odo_km;

            if ($shouldUpdateLatest) {
                $part->update([
                    'last_service_odo_km' => $recordOdo,
                    'last_service_date' => $recordDate,
                    'last_maintenance_record_id' => $record->id,
                    'is_active' => true,
                ]);
            }

            $updatedNames[] = $part->part_name;
        }

        return $updatedNames;
    }

    /**
     * Hitung KM After Service, sisa KM, target odo berikutnya, dan status kesehatan 1 sparepart.
     */
    public function formatSparepartStatus(VehicleSparepart $part, float $currentOdoKm): array
    {
        $intervalKm = max(1, (int) $part->interval_km);
        $warningThreshold = min(max(1, (int) $part->warning_threshold_km), max(1, $intervalKm - 1));

        $lastOdo = $part->last_service_odo_km !== null ? round((float) $part->last_service_odo_km, 1) : null;
        $lastDateStr = $part->last_service_date ? $part->last_service_date->toDateString() : null;

        $kmAfterService = null;
        $remainingKm = null;
        $nextServiceOdoKm = null;
        $usagePercent = 0.0;
        $kmStatus = 'untracked';

        if ($lastOdo !== null) {
            $kmAfterService = round(max(0.0, $currentOdoKm - $lastOdo), 1);
            $remainingKm = round($intervalKm - $kmAfterService, 1);
            $nextServiceOdoKm = round($lastOdo + $intervalKm, 1);
            $usagePercent = round(min(999.0, ($kmAfterService / $intervalKm) * 100), 1);

            if ($remainingKm <= 0) {
                $kmStatus = 'overdue';
            } elseif ($remainingKm <= $warningThreshold) {
                $kmStatus = 'due_soon';
            } else {
                $kmStatus = 'good';
            }
        }

        $nextServiceDate = null;
        $daysRemaining = null;
        $timeStatus = 'untracked';

        if ($lastDateStr !== null && $part->interval_months !== null && $part->interval_months > 0) {
            $nextDate = Carbon::parse($lastDateStr)->addMonths((int) $part->interval_months)->startOfDay();
            $nextServiceDate = $nextDate->toDateString();
            $daysRemaining = (int) now()->startOfDay()->diffInDays($nextDate, false);

            if ($daysRemaining <= 0) {
                $timeStatus = 'overdue';
            } elseif ($daysRemaining <= 14) {
                $timeStatus = 'due_soon';
            } else {
                $timeStatus = 'good';
            }
        }

        $rank = ['untracked' => 0, 'good' => 1, 'due_soon' => 2, 'overdue' => 3];
        $status = $rank[$kmStatus] >= $rank[$timeStatus] ? $kmStatus : $timeStatus;

        $triggerReason = null;
        if (in_array($status, ['overdue', 'due_soon'], true)) {
            $kmTrig = $kmStatus === $status;
            $timeTrig = $timeStatus === $status;
            $triggerReason = ($kmTrig && $timeTrig) ? 'km_and_time' : ($kmTrig ? 'km' : 'time');
        }

        $statusMeta = match ($status) {
            'overdue' => ['label' => 'Jatuh Tempo', 'badge' => 'danger'],
            'due_soon' => ['label' => 'Segera Servis', 'badge' => 'warning'],
            'good' => ['label' => 'Aman', 'badge' => 'success'],
            default => ['label' => 'Belum Diset', 'badge' => 'info'],
        };

        return [
            'id' => $part->id,
            'vehicle_id' => $part->vehicle_id,
            'part_code' => $part->part_code,
            'part_name' => $part->part_name,
            'category' => $part->category,
            'interval_km' => $intervalKm,
            'interval_months' => $part->interval_months,
            'warning_threshold_km' => $warningThreshold,
            'last_service_odo_km' => $lastOdo,
            'last_service_date' => $lastDateStr,
            'last_maintenance_record_id' => $part->last_maintenance_record_id,
            'is_active' => (bool) $part->is_active,
            'is_custom' => (bool) $part->is_custom,
            'km_after_service' => $kmAfterService,
            'remaining_km' => $remainingKm,
            'next_service_odo_km' => $nextServiceOdoKm,
            'usage_percent' => $usagePercent,
            'next_service_date' => $nextServiceDate,
            'days_remaining' => $daysRemaining,
            'trigger_reason' => $triggerReason,
            'status' => $status,
            'status_label' => $statusMeta['label'],
            'status_badge' => $statusMeta['badge'],
        ];
    }

    /**
     * Kembalikan status seluruh sparepart dan ringkasan angka untuk satu kendaraan.
     */
    public function getSparepartOverview(Vehicle $vehicle, bool $includeInactive = false): array
    {
        $this->ensureDefaultsForVehicle($vehicle);

        $currentOdo = round((float) ($vehicle->current_odometer_km ?? 0.0), 1);

        $query = $vehicle->spareparts()->orderBy('id', 'asc');
        if (!$includeInactive) {
            $query->where('is_active', true);
        }

        $items = $query->get()
            ->map(fn (VehicleSparepart $part) => $this->formatSparepartStatus($part, $currentOdo))
            ->values();

        $priority = ['overdue' => 0, 'due_soon' => 1, 'good' => 2, 'untracked' => 3];

        $sorted = $items->sort(function (array $a, array $b) use ($priority) {
            if (!$a['is_active'] && $b['is_active']) {
                return 1;
            }
            if ($a['is_active'] && !$b['is_active']) {
                return -1;
            }

            $pa = $priority[$a['status']] ?? 9;
            $pb = $priority[$b['status']] ?? 9;
            if ($pa !== $pb) {
                return $pa <=> $pb;
            }

            if ($a['usage_percent'] !== $b['usage_percent']) {
                return $b['usage_percent'] <=> $a['usage_percent'];
            }

            return strcmp($a['part_name'], $b['part_name']);
        })->values();

        $activeItems = $sorted->where('is_active', true);

        return [
            'vehicle_id' => $vehicle->id,
            'transmission_type' => $vehicle->transmission_type ?: self::inferTransmissionType($vehicle->model ?? ''),
            'current_odometer_km' => $currentOdo,
            'summary' => [
                'total_parts' => $activeItems->count(),
                'overdue_count' => $activeItems->where('status', 'overdue')->count(),
                'due_soon_count' => $activeItems->where('status', 'due_soon')->count(),
                'good_count' => $activeItems->where('status', 'good')->count(),
                'untracked_count' => $activeItems->where('status', 'untracked')->count(),
            ],
            'spareparts' => $sorted->all(),
        ];
    }

    /**
     * Buat kode unik aman untuk sparepart kustom.
     */
    public function makeCustomPartCode(Vehicle $vehicle, string $partName): string
    {
        $base = Str::slug($partName, '_');
        if ($base === '') {
            $base = 'custom_part';
        }
        $base = substr($base, 0, 48);
        $code = $base;
        $counter = 2;

        while ($vehicle->spareparts()->where('part_code', $code)->exists()) {
            $code = substr($base, 0, 42) . '_' . $counter;
            $counter++;
        }

        return $code;
    }
}
