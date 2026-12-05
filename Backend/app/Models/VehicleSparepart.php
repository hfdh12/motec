<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class VehicleSparepart extends Model
{
    use HasFactory;

    protected $guarded = ['id'];

    protected $casts = [
        'interval_km' => 'integer',
        'interval_months' => 'integer',
        'warning_threshold_km' => 'integer',
        'last_service_odo_km' => 'float',
        'last_service_date' => 'date',
        'is_active' => 'boolean',
        'is_custom' => 'boolean',
    ];

    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function lastMaintenanceRecord(): BelongsTo
    {
        return $this->belongsTo(MaintenanceRecord::class, 'last_maintenance_record_id');
    }

    public function serviceItems(): HasMany
    {
        return $this->hasMany(MaintenanceRecordItem::class, 'vehicle_sparepart_id');
    }
}
