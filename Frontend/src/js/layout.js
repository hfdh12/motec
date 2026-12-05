// ==============================================================================
// MOTEC Shared Navbar & Mobile Bottom Navigation Layout
// ==============================================================================

const NAV_ITEMS = [
  { key: 'dashboard', href: '/index.html', icon: '📊', label: 'Dashboard', mobileLabel: 'Dashboard' },
  { key: 'diagnostics', href: '/diagnostics.html', icon: '🩺', label: 'Pengecekan Teknis', mobileLabel: 'Pengecekan' },
  { key: 'live-hud', href: '/live-hud.html', icon: '⚡', label: 'Live Cockpit HUD', mobileLabel: 'Live HUD' },
  { key: 'dtc-scanner', href: '/dtc-scanner.html', icon: '⚠️', label: 'Scanner DTC', mobileLabel: 'DTC Error' },
  { key: 'elm327', href: '/elm327.html', icon: '🔌', label: 'ELM327 OBD-II', mobileLabel: 'ELM327' },
  { key: 'simulator', href: '/simulator.html', icon: '🧪', label: 'Simulator ECU', mobileLabel: 'Simulator' },
  { key: 'maintenance', href: '/maintenance.html', icon: '🔧', label: 'Riwayat Servis', mobileLabel: null },
];

export function buildPageUrl(path, vehicleId) {
  if (!vehicleId) return path;
  return `${path}?vehicle_id=${encodeURIComponent(vehicleId)}`;
}

export function initLayout(activeKey, vehicleId = null) {
  const headerEl = document.getElementById('appNavbar');
  const mobileEl = document.getElementById('appMobileNav');

  if (headerEl) {
    const linksHtml = NAV_ITEMS.map(
      (item) => `
        <a href="${buildPageUrl(item.href, vehicleId)}" class="nav-link ${item.key === activeKey ? 'active' : ''}">
          <span>${item.icon}</span> ${item.label}
        </a>
      `
    ).join('');

    headerEl.innerHTML = `
      <a href="${buildPageUrl('/index.html', vehicleId)}" class="brand-container">
        <div class="brand-logo">M</div>
        <div class="brand-title">
          <span>MOTEC</span>
          <span class="tagline">Motor Technical Check</span>
        </div>
      </a>

      <nav class="nav-links">
        ${linksHtml}
      </nav>

      <div style="display: flex; align-items: center; gap: 12px;">
        <div style="display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;">
          <span class="pulse-dot online" id="wsStatusDot"></span>
          <span id="wsStatusLabel" style="color: #00e676;">ECU Ready</span>
        </div>
      </div>
    `;
  }

  if (mobileEl) {
    const mobileLinksHtml = NAV_ITEMS.filter((i) => i.mobileLabel)
      .map(
        (item) => `
          <a href="${buildPageUrl(item.href, vehicleId)}" class="mobile-nav-item ${item.key === activeKey ? 'active' : ''}">
            <span class="mobile-nav-icon">${item.icon}</span>
            <span>${item.mobileLabel}</span>
          </a>
        `
      )
      .join('');

    mobileEl.innerHTML = mobileLinksHtml;
  }
}
