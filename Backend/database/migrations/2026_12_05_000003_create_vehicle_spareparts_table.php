<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('vehicle_spareparts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('vehicle_id')->constrained('vehicles')->onDelete('cascade');
            $table->string('part_code', 60);
            $table->string('part_name', 120);
            $table->string('category', 60);
            $table->integer('interval_km');
            $table->integer('interval_months')->nullable();
            $table->integer('warning_threshold_km')->default(500);
            $table->double('last_service_odo_km')->nullable();
            $table->date('last_service_date')->nullable();
            $table->foreignId('last_maintenance_record_id')
                ->nullable()
                ->constrained('maintenance_records')
                ->nullOnDelete();
            $table->boolean('is_active')->default(true);
            $table->boolean('is_custom')->default(false);
            $table->timestamps();

            $table->unique(['vehicle_id', 'part_code'], 'uq_vehicle_part_code');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('vehicle_spareparts');
    }
};
