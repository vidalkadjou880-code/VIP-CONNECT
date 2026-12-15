/** Chauffeurs, voyages et flotte */
Object.assign(app, {
    _driverMap: null,
    _driverMarker: null,
    _driverWatchId: null,
    _driverActiveTrip: null,
    _driverLastSentAt: 0,
    _driverLastLocation: null,
    _adminLiveMap: null,
    _adminVehicleMarkers: [],
    _driverInvite: null,

    // 1. GESTION DES CHAUFFEURS DANS LA CONSOLE ADMIN
    handleAddDriver: async function(event) {
        if (event) event.preventDefault();
        const value = id => document.getElementById(id).value.trim();
        const driver = {
            id: 'DRV-' + Date.now(),
            firstname: value('drv-firstname'), lastname: value('drv-lastname'),
            email: this.normalizeEmail(value('drv-email')), phone: this.normalizePhone(value('drv-phone')),
            vehicleName: value('drv-vehicle') || 'Changan VIP #1'
        };
        if (!driver.firstname || !driver.lastname || !driver.email.includes('@') || !driver.phone) {
            this.showModalAlert("Veuillez remplir le nom, prénom, email et téléphone du chauffeur.", "Champs Requis", "warning");
            return;
        }
        if (this.state.drivers.some(d => this.normalizeEmail(d.email) === driver.email)) {
            this.showModalAlert("Un chauffeur avec cette adresse email existe déjà.", "Chauffeur Existant", "warning");
            return;
        }
        try {
            await window.vipSupabase.addDriver(driver);
        } catch (err) {
            this.showModalAlert(this.errorText(), "Chauffeur Non Enregistré", "error");
            return;
        }
        document.getElementById('form-add-driver').reset();
        this.syncWithSupabase();
        await this.sendDriverInvite(driver);
    },

    sendDriverInvite: async function(driver) {
        this.showToast(`Envoi de l'email d'activation à ${driver.email}...`, "info");
        const result = await this.api('notifications/send-driver-invite', { driverId: driver.id });
        if (result.success) {
            this.showModalAlert(`Le lien d'activation a été envoyé à ${driver.firstname} ${driver.lastname} (${driver.email}).`, "Invitation Envoyée", "success");
        } else {
            this.showModalAlert(
                `Le chauffeur est enregistré, mais l'email n'est pas parti : ${result.error}\n\nIl peut quand même s'activer depuis la page de connexion, lien « Activer mon compte chauffeur ».`,
                "Email Non Envoyé", "warning");
        }
    },

    resendDriverInviteEmail: async function(driverId) {
        const driver = this.state.drivers.find(d => d.id === driverId);
        if (driver) await this.sendDriverInvite(driver);
    },

    toggleDriverStatus: async function(driverId) {
        const driver = this.state.drivers.find(d => d.id === driverId);
        if (!driver) return;
        const status = driver.status === 'suspendu' ? 'actif' : 'suspendu';
        try {
            await window.vipSupabase.setDriverStatus(driverId, status);
        } catch (err) {
            this.showModalAlert(this.errorText(), "Modification Impossible", "error");
            return;
        }
        driver.status = status;
        this.renderDriversTable();
        this.showToast(`Accès ${status === 'suspendu' ? 'suspendu' : 'réactivé'} pour ${driver.firstname} ${driver.lastname}.`, status === 'suspendu' ? "warning" : "success");
    },

    deleteDriverAccess: function(driverId) {
        const driver = this.state.drivers.find(d => d.id === driverId);
        if (!driver) return;
        this.showModalConfirm(
            `Voulez-vous vraiment supprimer l'accès Chauffeur de ${driver.firstname} ${driver.lastname} (${driver.email}) ?`,
            "Supprimer l'accès Chauffeur",
            async () => {
                try {
                    await window.vipSupabase.deleteDriver(driverId);
                } catch (err) {
                    this.showModalAlert(this.errorText(), "Suppression Impossible", "error");
                    return;
                }
                this.state.drivers = this.state.drivers.filter(d => d.id !== driverId);
                this.renderDriversTable();
                this.showToast(`Accès chauffeur supprimé pour ${driver.firstname} ${driver.lastname}.`, "success");
            },
            null, "Oui, supprimer l'accès", "Annuler");
    },

    // 2. ACTIVATION DU COMPTE CHAUFFEUR
    openDriverActivationPage: function(invite = null) {
        this._driverInvite = invite;
        const direct = !!(invite && invite.token);
        document.getElementById('driver-setup-email-group').classList.toggle('hidden', direct);
        document.getElementById('driver-setup-otp-group').classList.toggle('hidden', direct);
        document.getElementById('driver-setup-email').required = !direct;
        document.getElementById('driver-setup-otp').required = !direct;
        document.getElementById('driver-setup-email').value = invite ? invite.email : '';
        document.getElementById('driver-setup-otp').value = '';
        document.getElementById('driver-setup-email-display').innerText = direct
            ? `Choisissez votre mot de passe pour ${invite.email}.`
            : "Saisissez votre email chauffeur, demandez un code, puis choisissez votre mot de passe.";
        this.showSection('driver-setup');
    },

    checkDriverInviteUrl: function() {
        const params = new URLSearchParams(window.location.search);
        if (!params.get('driver_invite')) return false;
        const invite = { email: this.normalizeEmail(params.get('email')), token: params.get('token'), type: params.get('type') || 'magiclink' };
        window.history.replaceState(null, '', window.location.pathname);
        this.openDriverActivationPage(invite);
        return true;
    },

    requestDriverCode: async function() {
        const email = this.normalizeEmail(document.getElementById('driver-setup-email').value);
        if (!email.includes('@')) {
            this.showModalAlert("Saisissez d'abord votre adresse email.", "Email Requis", "warning");
            return;
        }
        const result = await window.vipSupabase.sendCode(email);
        if (result.success) this.showToast(`Code envoyé à ${email}.`, "success");
        else this.showModalAlert(`Le code n'a pas pu être envoyé : ${result.error}`, "Envoi Impossible", "error");
    },

    handleDriverPasswordSetup: async function(event) {
        if (event) event.preventDefault();
        const password = document.getElementById('driver-setup-pass').value;
        if (!this.checkNewPassword(password, document.getElementById('driver-setup-pass-confirm').value)) return;
        const db = window.vipSupabase;
        const invite = this._driverInvite;
        const btn = document.getElementById('btn-driver-activate');
        btn.disabled = true;
        await this.withAuth(async () => {
            const verified = invite && invite.token
                ? await db.verifyTokenHash(invite.token, invite.type)
                : await db.verifyCode(this.normalizeEmail(document.getElementById('driver-setup-email').value), document.getElementById('driver-setup-otp').value.trim());
            if (!verified.success) {
                // Le lien ne sert qu'une fois : on bascule sur le code par email
                if (invite && invite.token) this.openDriverActivationPage({ email: invite.email });
                this.showModalAlert("Ce lien ou ce code est incorrect ou a expiré. Demandez un nouveau code par email.", "Activation Impossible", "error");
                return;
            }
            const ctx = await db.myContext();
            if (!ctx.driver) {
                await db.signOut();
                this.showModalAlert("Aucun compte chauffeur n'est enregistré avec cette adresse email. Demandez à l'administrateur de vous ajouter d'abord.", "Chauffeur Introuvable", "warning");
                return;
            }
            const saved = await db.setPassword(password);
            if (!saved.success) {
                await db.signOut();
                this.openDriverActivationPage({ email: ctx.email });
                this.showModalAlert(`Mot de passe refusé : ${saved.error}. Demandez un nouveau code pour recommencer.`, "Activation Impossible", "error");
                return;
            }
            await db.driverActivated();
            this._driverInvite = null;
            document.getElementById('form-driver-setup').reset();
            if (await this.openSession()) this.welcome();
        });
        btn.disabled = false;
    },

    // 3. VOYAGE EN COURS ET PARTAGE GPS
    updateDriverTripUi: function(active, message) {
        const btn = document.getElementById('btn-driver-start-trip');
        const label = document.getElementById('driver-gps-status-label');
        if (btn) {
            btn.className = active ? 'btn-outline' : 'btn-gold';
            Object.assign(btn.style, active
                ? { background: '#dc2626', color: '#ffffff', borderColor: '#b91c1c' }
                : { background: '', color: '', borderColor: '' });
            const pendingTrip = !active && this.openTrip();
            btn.innerHTML = active
                ? '<i class="fas fa-stop-circle" style="margin-right: 8px;"></i> Terminer le voyage (Arrêter GPS)'
                : `<i class="fas fa-play-circle" style="margin-right: 8px;"></i> ${pendingTrip ? 'Reprendre le voyage en cours' : 'Commencer le voyage (Activer GPS en direct)'}`;
        }
        if (label && message) label.innerText = message;
    },

    // Voyage du jour resté ouvert, par exemple après un rechargement de la page
    openTrip: function() {
        const driver = this.state.currentDriver;
        return driver ? this.state.trips.find(t => t.status === 'en_cours' && t.driverId === driver.id && t.date === this.today()) : null;
    },

    toggleDriverTripTracking: async function() {
        if (this._driverWatchId !== null) {
            const saved = await this.stopDriverTripTrackingIfActive();
            this.updateDriverTripUi(false, saved ? "Voyage terminé et enregistré." : "Partage GPS arrêté, mais la fin du voyage n'a pas pu être enregistrée. Reprenez puis terminez le voyage quand le réseau revient.");
            return;
        }
        const driver = this.state.currentDriver;
        if (!driver) return;
        if (!('geolocation' in navigator)) {
            this.showModalAlert("La géolocalisation GPS n'est pas supportée par cet appareil.", "GPS Indisponible", "error");
            return;
        }
        const trip = this.openTrip() || {
            id: 'TRIP-' + Date.now(),
            date: this.today(),
            time: document.getElementById('driver-trip-time').value,
            route: document.getElementById('driver-trip-route').value,
            driverId: driver.id,
            driverName: `${driver.firstname} ${driver.lastname}`.trim(),
            driverPhone: driver.phone,
            vehicleId: 1,
            vehicleName: document.getElementById('driver-trip-vehicle').value.trim() || driver.vehicleName,
            status: 'en_cours',
            startedAt: new Date().toISOString(),
            endedAt: null
        };
        try {
            await window.vipSupabase.saveTrip(trip);
        } catch (err) {
            this.showModalAlert("Le départ n'a pas pu être enregistré. Vérifiez votre réseau et réessayez.", "Voyage Non Démarré", "error");
            return;
        }
        if (!this.state.trips.some(t => t.id === trip.id)) this.state.trips.unshift(trip);
        this._driverActiveTrip = trip;
        this._driverLastSentAt = 0;
        this.updateDriverTripUi(true, `Voyage en cours (${trip.route}, ${trip.vehicleName}). Gardez cette page ouverte pour partager votre position.`);

        this._driverWatchId = navigator.geolocation.watchPosition(async (pos) => {
            const { latitude: lat, longitude: lng, speed } = pos.coords;
            if (this._driverMap && this._driverMarker) {
                this._driverMarker.setLatLng([lat, lng]);
                this._driverMap.setView([lat, lng], 13, { animate: true });
            }
            if (Date.now() - this._driverLastSentAt < 6000) return;
            this._driverLastSentAt = Date.now();
            const label = document.getElementById('driver-gps-status-label');
            try {
                const location = {
                    vehicleId: 1, vehicleName: trip.vehicleName, route: trip.route, lat, lng,
                    speedKmh: speed ? Math.round(speed * 3.6) : 0, status: 'en_route',
                    driverName: trip.driverName, driverPhone: trip.driverPhone
                };
                this._driverLastLocation = location;
                await window.vipSupabase.updateVehicleLocation(location);
                if (label) label.innerText = `✅ Position envoyée à ${new Date().toLocaleTimeString('fr-FR')}`;
            } catch (err) {
                if (label) label.innerText = "⚠️ Position non envoyée (réseau). Nouvel essai automatique.";
            }
        }, (err) => {
            const label = document.getElementById('driver-gps-status-label');
            if (label) label.innerText = `⚠️ Erreur GPS : ${err.message}. Autorisez la localisation sur votre téléphone.`;
        }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
    },

    stopDriverTripTrackingIfActive: async function() {
        if (this._driverWatchId !== null) {
            navigator.geolocation.clearWatch(this._driverWatchId);
            this._driverWatchId = null;
        }
        const trip = this._driverActiveTrip;
        if (!trip) return true;
        this._driverActiveTrip = null;
        // Ne plus annoncer « en route » aux voyageurs une fois le voyage terminé
        if (this._driverLastLocation) {
            const location = { ...this._driverLastLocation, speedKmh: 0, status: 'arrive' };
            this._driverLastLocation = null;
            window.vipSupabase.updateVehicleLocation(location).catch(err => console.warn('[GPS]', err.message));
        }
        const ended = { ...trip, status: 'termine', endedAt: new Date().toISOString() };
        try {
            await window.vipSupabase.saveTrip(ended);
            Object.assign(this.state.trips.find(t => t.id === trip.id) || {}, ended);
            return true;
        } catch (err) {
            return false;
        }
    },

    renderDriversTable: function() {
        const tbody = document.getElementById('table-drivers-body');
        if (!tbody) return;
        const list = this.state.drivers || [];
        if (list.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Aucun chauffeur enregistré. Utilisez le formulaire ci-dessus pour ajouter votre premier chauffeur.</td></tr>`;
            return;
        }
        tbody.innerHTML = list.map(d => {
            let badge = d.passwordSet
                ? `<span class="badge badge-approved">Actif (Mot de passe créé)</span>`
                : `<span class="badge badge-pending">En attente mot de passe</span>`;
            if (d.status === 'suspendu') {
                badge = `<span class="badge badge-rejected">Accès suspendu</span>`;
            }
            return `
                <tr>
                    <td><strong>${this.esc(d.firstname)} ${this.esc(d.lastname)}</strong></td>
                    <td><span style="font-family:monospace;">${this.esc(d.phone)}</span></td>
                    <td>${this.esc(d.email)}</td>
                    <td><strong style="color:#9e7d47;">${this.esc(d.vehicleName)}</strong></td>
                    <td>${badge}</td>
                    <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                            <button type="button" class="btn-outline" style="width:auto;padding:6px 10px;font-size:11.5px;" onclick="app.resendDriverInviteEmail(${this.jsArg(d.id)})" title="Envoyer le code d'activation par email">
                                <i class="fas fa-envelope"></i> Email
                            </button>
                            <button type="button" class="btn-outline" style="width:auto;padding:6px 10px;font-size:11.5px;border-color:${d.status === 'suspendu' ? '#16a34a' : '#d97706'};color:${d.status === 'suspendu' ? '#16a34a' : '#d97706'};" onclick="app.toggleDriverStatus(${this.jsArg(d.id)})">
                                <i class="fas ${d.status === 'suspendu' ? 'fa-unlock' : 'fa-ban'}"></i> ${d.status === 'suspendu' ? 'Réactiver' : 'Suspendre'}
                            </button>
                            <button type="button" class="btn-outline" style="width:auto;padding:6px 10px;font-size:11.5px;border-color:#dc2626;color:#dc2626;" onclick="app.deleteDriverAccess(${this.jsArg(d.id)})">
                                <i class="fas fa-trash-alt"></i> Supprimer accès
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    },

    initDriverSpace: function() {
        const drv = this.state.currentDriver;
        if (drv) {
            const nameEl = document.getElementById('driver-welcome-name');
            if (nameEl) nameEl.innerText = `Bienvenue, ${drv.firstname} ${drv.lastname}`;
            const vehBadge = document.getElementById('driver-vehicle-badge');
            if (vehBadge) vehBadge.innerText = `Véhicule assigné : ${drv.vehicleName || 'Changan VIP #1'}`;
            const vehInput = document.getElementById('driver-trip-vehicle');
            if (vehInput && !vehInput.dataset.edited) vehInput.value = drv.vehicleName || 'Changan VIP #1';
        }

        if (!this._driverMap && typeof L !== 'undefined' && document.getElementById('driver-space-map')) {
            this._driverMap = this.setupBaseMapWithAgencies('driver-space-map');
            if (this._driverMap) {
                const { douala } = this.AGENCIES_COORDS;
                this._driverMarker = L.marker([douala.lat, douala.lng], {
                    icon: this.createVehicleMarkerIcon(),
                    zIndexOffset: 1000
                }).addTo(this._driverMap).bindPopup('<strong>Votre véhicule</strong>');
            }
        } else if (this._driverMap) {
            this._driverMap.invalidateSize();
        }
        const openTrip = this.openTrip();
        if (openTrip) {
            document.getElementById('driver-trip-route').value = openTrip.route;
            document.getElementById('driver-trip-time').value = openTrip.time;
        }
        this.updateDriverTripUi(this._driverWatchId !== null);
        this.renderDriverPassengersList();
    },

    renderDriverPassengersList: function() {
        const box = document.getElementById('driver-passengers-list');
        if (!box) return;
        const route = document.getElementById('driver-trip-route')?.value || 'Douala - Yaoundé';
        const time = document.getElementById('driver-trip-time')?.value || '15:00';
        const today = this.today();

        const pax = this.activeReservations().filter(r => r.date === today && r.route === route && r.time === time);
        if (pax.length === 0) {
            box.innerHTML = `<div style="padding:12px;background:#faf8f5;border-radius:8px;border:1px solid #e2e8f0;">Aucun passager enregistré pour le départ d'aujourd'hui (${today}) à ${time} sur ${route}.</div>`;
            return;
        }
        box.innerHTML = pax.map((p, i) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid #e2e8f0;flex-wrap:wrap;gap:8px;">
                <div>
                    <strong>${i + 1}. ${this.esc(p.passengerName || 'Passager')}</strong> (${this.esc(p.phone)}) &bull; Place : <strong>${this.esc(this.formatSeatLabel(p.seatId))}</strong>
                </div>
                <div>
                    ${this.paymentBadge(p)}
                    ${p.boarded
                        ? '<span class="badge badge-approved">A voyagé ✓ (QR scanné)</span>'
                        : '<span class="badge badge-pending">En attente scan QR</span>'}
                </div>
            </div>
        `).join('');
    },

    showAllTripsHistory: function() {
        const dateEl = document.getElementById('admin-trips-date');
        if (dateEl) dateEl.value = '';
        this.renderAdminTripsHistory();
    },

    renderAdminTripsHistory: function() {
        const tbody = document.getElementById('table-admin-trips-body');
        if (!tbody) return;
        const selectedDate = document.getElementById('admin-trips-date')?.value || '';

        let list = [...(this.state.trips || [])];
        if (selectedDate) {
            list = list.filter(t => t.date === selectedDate);
        }

        // Compléter avec les réservations de la date sélectionnée même si aucun chauffeur n'a encore cliqué "Commencer"
        const resForDate = this.activeReservations().filter(r => !selectedDate || r.date === selectedDate);
        resForDate.forEach(r => {
            const exists = list.some(t => t.date === r.date && t.time === r.time && t.route === r.route);
            if (!exists) {
                list.push({
                    id: `AUTO-${r.date}-${r.time}`,
                    date: r.date,
                    time: r.time,
                    route: r.route,
                    driverName: r.driverName || 'Non démarré par chauffeur',
                    vehicleName: `Changan VIP #${r.vehicleId || 1}`,
                    status: 'programme'
                });
            }
        });

        list.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

        if (list.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Aucun voyage enregistré pour ${selectedDate ? 'le ' + selectedDate : 'le moment'}.</td></tr>`;
            return;
        }

        tbody.innerHTML = list.map(t => {
            const pax = this.activeReservations().filter(r => r.date === t.date && r.route === t.route && r.time === t.time);
            const boardedCount = pax.filter(r => r.boarded).length;
            const paxSummary = pax.length > 0
                ? pax.map(p => `${this.esc(p.passengerName)} (${p.boarded ? '✅ Voyagé' : '⏳ Non scanné'})`).join('<br>')
                : '<span style="color:var(--text-muted);">0 passager</span>';

            let statusBadge = '<span class="badge badge-pending">Programmé</span>';
            if (t.status === 'en_cours') statusBadge = '<span class="badge badge-approved">En route (GPS Live)</span>';
            else if (t.status === 'termine') statusBadge = '<span class="badge" style="background:#e2e8f0;color:#1e293b;">Terminé ✓</span>';

            return `
                <tr>
                    <td><strong>${this.esc(t.date)}</strong> à <strong>${this.esc(t.time)}</strong></td>
                    <td>${this.esc(t.route)}</td>
                    <td><strong>${this.esc(t.driverName || '-')}</strong></td>
                    <td><span style="color:#9e7d47;font-weight:700;">${this.esc(t.vehicleName || 'Changan VIP #1')}</span></td>
                    <td style="white-space:normal;min-width:200px;font-size:12.5px;">
                        <strong>${boardedCount}/${pax.length} voyagé(s)</strong><br>${paxSummary}
                    </td>
                    <td>${statusBadge}</td>
                </tr>
            `;
        }).join('');
    },

    initAdminLiveMap: function() {
        const el = document.getElementById('admin-live-map');
        if (!el || typeof L === 'undefined') return;
        if (!this._adminLiveMap) {
            this._adminLiveMap = this.setupBaseMapWithAgencies('admin-live-map');
        } else {
            this._adminLiveMap.invalidateSize();
        }
        this.refreshAdminLiveMap(false);
    },

    refreshAdminLiveMap: async function(manual = false) {
        if (!this._adminLiveMap) return;
        let locs = [];
        try {
            locs = await window.vipSupabase.fetchVehicleLocations();
        } catch (err) {
            if (manual) this.showToast("Position des véhicules indisponible. Vérifiez votre connexion.", "error");
            return;
        }

        // Nettoyer les anciens marqueurs
        this._adminVehicleMarkers.forEach(m => this._adminLiveMap.removeLayer(m));
        this._adminVehicleMarkers = [];

        const summaryEl = document.getElementById('admin-live-gps-summary');
        if (locs.length === 0) {
            if (summaryEl) summaryEl.innerText = 'Aucun véhicule en partage GPS actif pour le moment.';
            return;
        }

        locs.forEach(loc => {
            if (!loc.lat || !loc.lng) return;
            const m = L.marker([Number(loc.lat), Number(loc.lng)], {
                icon: this.createVehicleMarkerIcon(),
                zIndexOffset: 1000
            }).addTo(this._adminLiveMap);
            const drvTxt = this.esc(loc.driver_name || 'Chauffeur VIP');
            const speed = Number(loc.speed_kmh) || 0;
            m.bindPopup(`<strong>${this.esc(loc.vehicle_name || 'Changan VIP #1')}</strong><br>Chauffeur : ${drvTxt}<br>Trajet : ${this.esc(loc.route || '-')}<br>Vitesse : ${speed} km/h`);
            this._adminVehicleMarkers.push(m);
            if (manual) {
                this._adminLiveMap.setView([Number(loc.lat), Number(loc.lng)], 12, { animate: true });
                m.openPopup();
            }
        });

        const first = locs[0];
        if (summaryEl) {
            summaryEl.innerHTML = `<strong>${this.esc(first.vehicle_name || 'Changan VIP #1')}</strong> (Chauffeur : <strong>${this.esc(first.driver_name || '-')}</strong>) &bull; ${this.esc(first.route || '-')} &bull; MàJ ${first.updated_at ? this.esc(new Date(first.updated_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })) : '-'}`;
        }
        if (manual) this.showToast("Carte flotte administrateur actualisée !", "success");
    }
});
