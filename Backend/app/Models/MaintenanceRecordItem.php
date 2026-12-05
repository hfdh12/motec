<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MaintenanceRecordItem extends Model
{
    use HasFactory;

    protected $guarded = ['id'];

    protected $casts = [
        'odometer_km' => 'float',
    ];

    public function maintenanceRecord(): BelongsTo
    {
        return $this->belongsTo(MaintenanceRecord::class);
    }

    public function sparepart(): BelongsTo
    {
        return $this->belongsTo(VehicleSparepart::class, 'vehicle_sparepart_id');
    }
}
