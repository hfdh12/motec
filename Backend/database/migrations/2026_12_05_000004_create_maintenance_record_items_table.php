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
        Schema::create('maintenance_record_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('maintenance_record_id')
                ->constrained('maintenance_records')
                ->onDelete('cascade');
            $table->foreignId('vehicle_sparepart_id')
                ->constrained('vehicle_spareparts')
                ->onDelete('cascade');
            $table->string('action_type', 30)->default('replaced'); // replaced, cleaned, inspected
            $table->double('odometer_km');
            $table->timestamps();

            $table->unique(['maintenance_record_id', 'vehicle_sparepart_id'], 'uq_maint_record_part');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('maintenance_record_items');
    }
};
