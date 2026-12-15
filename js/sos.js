/** Bouton SOS et alertes */
Object.assign(app, {
    _sosTimer: null,
    _sosStartTime: 0,
    _sosSending: false,

    // Ne confirme l'alerte que si elle est vraiment partie (base de données ou email)
    triggerSosEmergencyAlert: async function() {
        if (this._sosSending) return;
        this._sosSending = true;
        this.showToast("🚨 Envoi de votre alerte SOS...", "error");
        const user = this.state.currentUser;
        let recorded = false;
        let position = null;
        try {
            if (user && 'geolocation' in navigator) {
                position = await new Promise(resolve => navigator.geolocation.getCurrentPosition(
                    p => resolve(p.coords), () => resolve(null), { enableHighAccuracy: true, timeout: 5000 }));
            }
            if (user) {
                const alert = {
                    id: `SOS-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    userName: `${user.firstname} ${user.lastname}`.trim(), userPhone: user.phone, userEmail: user.email,
                    lat: position ? position.latitude : null, lng: position ? position.longitude : null
                };
                for (let attempt = 0; attempt < 3 && !recorded; attempt++) {
                    try {
                        await window.vipSupabase.saveSosAlert(alert);
                        recorded = true;
                    } catch (err) {
                        // Déjà enregistrée : la réponse du premier essai s'était perdue
                        if (/duplicate key/i.test(err.message)) recorded = true;
                        else await new Promise(r => setTimeout(r, 1500));
                    }
                }
                if (recorded) await this.api('notifications/send-sos-alert', { id: alert.id });
            }
        } finally {
            this._sosSending = false;
        }
        if (recorded) {
            this.showModalAlert(
                `Votre alerte est enregistrée${position ? ' avec votre position GPS' : ', mais sans position GPS'}.\n\nAppelez aussi le +237 656 70 13 77 : c'est le moyen le plus rapide de joindre l'équipe.\nPolice : 117 — Secours : 118 ou 119.`,
                "Alerte SOS Enregistrée", "error");
        } else {
            this.showModalAlert(
                "⚠️ VOTRE ALERTE N'EST PAS PARTIE.\n\nAppelez tout de suite le +237 656 70 13 77.\nPolice : 117 — Secours : 118 ou 119.",
                "Alerte SOS Non Envoyée", "error");
        }
    },

    resolveSosAlertItem: async function(id) {
        const item = this.state.sosAlerts.find(a => a.id === id);
        try {
            await window.vipSupabase.resolveSosAlert(id);
        } catch (err) {
            this.showModalAlert(this.errorText(), "Modification Impossible", "error");
            return;
        }
        if (item) item.status = 'resolved';
        this.renderSosAlertsTable();
        this.updateAdminSosBadge();
        this.showToast("Alerte SOS marquée comme traitée.", "success");
    },

    startSosHold: function(ev) {
        if (ev && ev.cancelable) ev.preventDefault();
        if (this._sosTimer) return;
        const bar = document.getElementById('sos-progress-bar');
        const label = document.getElementById('sos-btn-label');
        this._sosStartTime = Date.now();
        const duration = 3000;

        this._sosTimer = setInterval(() => {
            const elapsed = Date.now() - this._sosStartTime;
            const pct = Math.min(100, (elapsed / duration) * 100);
            if (bar) bar.style.width = pct + '%';
            const remaining = Math.max(0, ((duration - elapsed) / 1000)).toFixed(1);
            if (label) label.innerHTML = `<i class="fas fa-bell"></i> Maintenez... ${remaining}s`;

            if (elapsed >= duration) {
                this.cancelSosHold();
                this.triggerSosEmergencyAlert();
            }
        }, 50);
    },

    cancelSosHold: function() {
        if (this._sosTimer) {
            clearInterval(this._sosTimer);
            this._sosTimer = null;
        }
        const bar = document.getElementById('sos-progress-bar');
        const label = document.getElementById('sos-btn-label');
        if (bar) bar.style.width = '0%';
        if (label) label.innerHTML = '<i class="fas fa-bell"></i> SOS — Maintenir 3s';
    },

    updateAdminSosBadge: function() {
        const badge = document.getElementById('admin-sos-badge');
        if (!badge) return;
        const activeCount = (this.state.sosAlerts || []).filter(a => a.status === 'active').length;
        if (activeCount > 0) {
            badge.innerText = activeCount;
            badge.style.display = 'inline-block';
        } else {
            badge.style.display = 'none';
        }
    },

    renderSosAlertsTable: function() {
        const tbody = document.getElementById('table-sos-body');
        if (!tbody) return;
        const list = this.state.sosAlerts || [];
        if (list.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px;">Aucune alerte SOS reçue. Tout est calme ✓</td></tr>`;
            return;
        }
        tbody.innerHTML = list.map(a => {
            const dt = a.created_at || a.createdAt;
            const timeStr = dt ? new Date(dt).toLocaleString('fr-FR') : '-';
            const lat = Number(a.lat), lng = Number(a.lng);
            const posHtml = (lat && lng)
                ? `<a href="https://www.google.com/maps?q=${lat},${lng}" target="_blank" rel="noopener noreferrer" style="color:#dc2626;font-weight:700;">📍 Voir sur Maps ↗</a>`
                : 'Non fournie';
            const isResolved = a.status === 'resolved';
            return `
                <tr style="${!isResolved ? 'background:rgba(239,68,68,0.08);' : ''}">
                    <td>${timeStr}</td>
                    <td><strong>${this.esc(a.user_name || 'Client')}</strong></td>
                    <td><span style="font-family:monospace;">${this.esc(a.user_phone || '-')}</span></td>
                    <td>${posHtml}</td>
                    <td>${isResolved ? '<span class="badge badge-approved">Traitée ✓</span>' : '<span class="badge badge-rejected">🚨 URGENCE ACTIVE</span>'}</td>
                    <td>
                        ${!isResolved ? `<button type="button" class="btn-outline" style="width:auto;padding:5px 10px;font-size:11.5px;" onclick="app.resolveSosAlertItem(${this.jsArg(a.id)})">Marquer traitée</button>` : '—'}
                    </td>
                </tr>
            `;
        }).join('');
    }
});
