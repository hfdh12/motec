<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class MaintenanceRecord extends Model
{
    use HasFactory;

    protected $guarded = ['id'];

    protected $casts = [
        'service_date' => 'date',
        'odometer_km' => 'float',
        'cost_idr' => 'integer',
    ];

    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(MaintenanceRecordItem::class);
    }

    public function spareparts(): BelongsToMany
    {
        return $this->belongsToMany(VehicleSparepart::class, 'maintenance_record_items')
            ->withPivot(['action_type', 'odometer_km'])
            ->withTimestamps();
    }
}
